import { Comment, Movie } from "../types";

/**
 * Answers the API's read requests from the saved copy in public/saved.
 * backend/scripts/export_saved_movies.py builds those files.
 */

export class NotInSavedCopyError extends Error {
  constructor() {
    super("This movie isn't in the saved selection");
    this.name = "NotInSavedCopyError";
    // Needed for instanceof to work in ES5 output.
    Object.setPrototypeOf(this, NotInSavedCopyError.prototype);
  }
}

const loads: Record<string, Promise<any> | undefined> = {};

function load<T>(name: string): Promise<T[]> {
  const started = loads[name];
  if (started) return started;

  const loading = fetch(`${process.env.PUBLIC_URL || ""}/saved/${name}`)
    .then((response) => {
      if (!response.ok) throw new Error(`Saved copy failed: ${response.status}`);
      return response.json();
    })
    .catch((error) => {
      loads[name] = undefined; // Let the next request try again.
      throw error;
    });
  loads[name] = loading;
  return loading;
}

const loadMovies = () => load<Movie>("movies.json");

const inRange = (value: number | undefined, min?: number, max?: number) =>
  (min === undefined || (value !== undefined && value >= min)) &&
  (max === undefined || (value !== undefined && value <= max));

/** A filter for the API's `mod` comparisons, such as "gte" for "at least". */
export function compare(
  field: "year" | "rating",
  target: number | undefined,
  mod = "eq",
): (movie: Movie) => boolean {
  return (movie) => {
    const value = field === "year" ? movie.year : movie.imdb?.rating;
    if (value === undefined || target === undefined) return false;
    switch (mod) {
      case "ne": return value !== target;
      case "gt": return value > target;
      case "gte": return value >= target;
      case "lt": return value < target;
      case "lte": return value <= target;
      default: return value === target;
    }
  };
}

/** Ranks a movie for a search: 0 is no match, and title matches come first. */
function searchScore(movie: Movie, words: string[]): number {
  const title = movie.title.toLowerCase();
  const people = [...(movie.cast || []), ...(movie.directors || [])]
    .join(" ")
    .toLowerCase();
  const rest = [movie.plot, movie.fullplot, ...movie.genres]
    .join(" ")
    .toLowerCase();

  let score = 0;
  for (const word of words) {
    if (title.indexOf(word) >= 0) score += 100;
    else if (people.indexOf(word) >= 0) score += 10;
    else if (rest.indexOf(word) >= 0) score += 1;
    else return 0;
  }
  return score;
}

function search(movies: Movie[], text: string): Movie[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return movies
    .map((movie, index) => ({ movie, index, score: searchScore(movie, words) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ movie }) => movie);
}

const page = (movies: Movie[], params: Record<string, any>) => {
  const skip = params.skip ?? 0;
  return movies.slice(skip, skip + (params.limit ?? 10));
};

const uniqueSorted = (values: string[]) => Array.from(new Set(values)).sort();

export const savedData = {
  async movies(
    params: Record<string, any> = {},
    matches: (movie: Movie) => boolean = () => true,
  ): Promise<Movie[]> {
    let movies = (await loadMovies()).filter(
      (movie) =>
        matches(movie) &&
        (!params.type || movie.type === params.type) &&
        (!params.genre || movie.genres.indexOf(params.genre) >= 0) &&
        (!params.year || movie.year === params.year) &&
        inRange(movie.year, params.minYear, params.maxYear) &&
        inRange(movie.imdb?.rating, params.minRating, params.maxRating),
    );
    if (params.search) movies = search(movies, params.search);
    return page(movies, params);
  },

  async movieById(movieId: string): Promise<Movie> {
    const movie = (await loadMovies()).find(({ _id }) => _id === movieId);
    if (!movie) throw new NotInSavedCopyError();
    return movie;
  },

  async genres(): Promise<string[]> {
    const movies = await loadMovies();
    return uniqueSorted(
      movies.reduce<string[]>((all, movie) => all.concat(movie.genres), []),
    );
  },

  async types(): Promise<string[]> {
    return uniqueSorted((await loadMovies()).map((movie) => movie.type));
  },

  async comments(movieId: string): Promise<Comment[]> {
    const comments = await load<Comment>("comments.json");
    return comments.filter((comment) => comment.movie_id === movieId);
  },
};
