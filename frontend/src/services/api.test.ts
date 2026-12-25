/**
 * The site must show movies whether the API is up, asleep, slow or failing.
 * Each test loads fresh modules, because the data source is chosen once per visit.
 */

export {};

const movies = [
  { _id: "1", title: "Alien", plot: "A crew in space", genres: ["Horror"], cast: ["Sigourney Weaver"], directors: ["Ridley Scott"], year: 1979, runtime: 117, type: "movie", poster: "https://p/1", valid_poster: true, imdb: { rating: 8.5, votes: 9, id: 1 } },
  { _id: "2", title: "Gladiator", plot: "A general in Rome", genres: ["Action", "Drama"], cast: ["Russell Crowe"], directors: ["Ridley Scott"], year: 2000, runtime: 155, type: "movie", poster: "https://p/2", valid_poster: true, imdb: { rating: 8.5, votes: 8, id: 2 } },
  { _id: "3", title: "Space Jam", plot: "Basketball", genres: ["Comedy"], cast: ["Michael Jordan"], directors: ["Joe Pytka"], year: 1996, runtime: 88, type: "movie", poster: "https://p/3", valid_poster: true, imdb: { rating: 6.3, votes: 7, id: 3 } },
];
const comments = [
  { _id: "c1", movie_id: "1", name: "Ann", text: "Great", date: "2015-01-01T00:00:00" },
];
const liveMovie = { ...movies[0], _id: "live", title: "Live movie" };

type Api = "up" | "down" | "asleep" | "failing" | "missing";
let api: Api;

const reply = (status: number, data: unknown) => ({
  ok: status < 400,
  status,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

function load() {
  jest.resetModules();
  return {
    ...(require("./api") as typeof import("./api")),
    ...(require("./dataSource") as typeof import("./dataSource")),
    ...(require("./savedData") as typeof import("./savedData")),
  };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  global.fetch = jest.fn((url: string, init?: RequestInit) => {
    if (url === "/saved/movies.json") return Promise.resolve(reply(200, movies));
    if (url === "/saved/comments.json") return Promise.resolve(reply(200, comments));
    if (api === "up") return Promise.resolve(reply(200, [liveMovie]));
    if (api === "failing") return Promise.resolve(reply(500, { detail: "Database operation failed" }));
    if (api === "missing") return Promise.resolve(reply(404, { detail: "Not Found" }));
    if (api === "down") return Promise.reject(new TypeError("Failed to fetch"));
    return new Promise((_, reject) =>
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
    );
  }) as unknown as typeof fetch;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const titles = (list: { title: string }[]) => list.map(({ title }) => title);

test("uses the live API when it answers", async () => {
  api = "up";
  const { movieService, getSourceState } = load();
  expect(titles(await movieService.fetchMovies())).toEqual(["Live movie"]);
  expect(getSourceState().source).toBe("live");
});

test.each<Api>(["down", "failing"])("uses the saved copy when the API is %s", async (state) => {
  api = state;
  const { movieService, commentService, getSourceState } = load();
  expect(titles(await movieService.fetchMovies())).toEqual(["Alien", "Gladiator", "Space Jam"]);
  expect((await movieService.getMovieById("2")).title).toBe("Gladiator");
  expect(await movieService.getMovieGenres()).toEqual(["Action", "Comedy", "Drama", "Horror"]);
  expect(titles(await movieService.getMovieByGenre("Drama"))).toEqual(["Gladiator"]);
  expect(await commentService.fetchComments("1")).toHaveLength(1);
  expect(getSourceState().source).toBe("saved");
});

test("shows posters unless they are known to be broken", async () => {
  api = "up";
  const { movieService } = load();
  await movieService.fetchMovies();

  const { valid_poster, ...unchecked } = liveMovie;
  (global.fetch as jest.Mock).mockResolvedValueOnce(
    reply(200, [unchecked, { ...liveMovie, valid_poster: false }]),
  );
  const [first, second] = await movieService.fetchMovies();
  expect(first.poster).toBe(liveMovie.poster);
  expect(second.poster).not.toBe(liveMovie.poster);
});

test("stops waiting for a sleeping API after 4 seconds", async () => {
  api = "asleep";
  const { movieService } = load();
  let result: { title: string }[] | undefined;
  movieService.fetchMovies().then((list) => (result = list));

  jest.advanceTimersByTime(3900);
  await flush();
  expect(result).toBeUndefined();

  jest.advanceTimersByTime(200);
  await flush();
  expect(result).toHaveLength(3);
});

test("offers live data once the API wakes up, and waits for the visitor to switch", async () => {
  api = "down";
  const { movieService, getSourceState, switchToLive } = load();
  await movieService.fetchMovies();

  api = "up";
  jest.advanceTimersByTime(15000);
  await flush();
  expect(getSourceState()).toMatchObject({ source: "saved", liveReady: true });

  switchToLive();
  expect(titles(await movieService.fetchMovies())).toEqual(["Live movie"]);
});

test("falls back when the API stops working mid-visit", async () => {
  api = "up";
  const { movieService, getSourceState } = load();
  await movieService.fetchMovies();

  api = "failing";
  expect(await movieService.fetchMovies()).toHaveLength(3);
  expect(getSourceState()).toMatchObject({ source: "saved", generation: 1 });
});

test("keeps errors about the request itself", async () => {
  api = "up";
  const { movieService, getSourceState } = load();
  await movieService.fetchMovies();

  api = "missing";
  await expect(movieService.getMovieById("nope")).rejects.toThrow("404");
  expect(getSourceState().source).toBe("live");
});

describe("saved copy", () => {
  beforeEach(() => {
    api = "down";
  });

  test("filters and pages", async () => {
    const { movieService } = load();
    expect(titles(await movieService.fetchMovies({ minRating: 8 }))).toEqual(["Alien", "Gladiator"]);
    expect(titles(await movieService.fetchMovies({ minYear: 2000 }))).toEqual(["Gladiator"]);
    expect(titles(await movieService.fetchMovies({ skip: 1, limit: 1 }))).toEqual(["Gladiator"]);
    expect(titles(await movieService.getMovieByYear(1996, { mod: "lte" }))).toEqual(["Alien", "Space Jam"]);
    expect(titles(await movieService.getMovieByYear(1996, { mod: "lt" }))).toEqual(["Alien"]);
  });

  test("searches titles, people and plots, with title matches first", async () => {
    const { movieService } = load();
    expect(titles(await movieService.fetchMovies({ search: "space" }))).toEqual(["Space Jam", "Alien"]);
    expect(titles(await movieService.fetchMovies({ search: "ridley rome" }))).toEqual(["Gladiator"]);
    expect(await movieService.fetchMovies({ search: "zzz" })).toEqual([]);
  });

  test("says when a movie isn't in it", async () => {
    const { movieService, NotInSavedCopyError } = load();
    await expect(movieService.getMovieById("nope")).rejects.toBeInstanceOf(NotInSavedCopyError);
  });
});
