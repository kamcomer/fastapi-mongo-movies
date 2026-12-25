import { Movie, Comment } from "../types";
import {
  API_BASE_URL,
  fetchWithLimit,
  liveFailed,
  resolveSource,
} from "./dataSource";
import { compare, savedData } from "./savedData";

/** How long a page waits for the live API before it uses the saved copy. */
const REQUEST_LIMIT_MS = 10000;

/**
 * Reads from the live API, or from the saved copy when the API is asleep,
 * too slow or failing. Errors about the request itself (4xx) still throw.
 */
async function read<T>(path: string, saved: () => Promise<T>): Promise<T> {
  if ((await resolveSource()) === "saved") return saved();

  let response: Response;
  let body: string;
  try {
    response = await fetchWithLimit(`${API_BASE_URL}${path}`, REQUEST_LIMIT_MS, {
      headers: { Accept: "application/json" },
    });
    body = await response.text();
  } catch (error) {
    console.warn("Live API didn't answer, using the saved copy:", error);
    liveFailed();
    return saved();
  }

  if (response.status >= 500) {
    console.warn("Live API failed, using the saved copy:", response.status);
    liveFailed();
    return saved();
  }
  if (!response.ok) {
    console.error("API Error:", response.status, body);
    throw new Error(`HTTP error! status: ${response.status}, message: ${body}`);
  }
  return JSON.parse(body);
}

/** Builds a query string. Lists become repeated keys, and empty values are left out. */
function toQuery(params: Record<string, any> = {}): string {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    (Array.isArray(value) ? value : [value]).forEach((item) =>
      query.append(key, item.toString()),
    );
  });
  return query.toString();
}

/** Movies with broken posters are left out unless a caller asks for them. */
const movieQuery = (params?: Record<string, any>) =>
  toQuery({ include_invalid_posters: false, ...params });

export const movieService = {
  async fetchMovies(params?: Record<string, any>): Promise<Movie[]> {
    return processMovies(
      await read(`/movies/?${movieQuery(params)}`, () =>
        savedData.movies(params),
      ),
    );
  },

  async getMovieByYear(year?: number, params?: {
    type?: string;
    skip?: number;
    limit?: number;
    mod?: string;
    include_invalid_posters?: boolean;
  }): Promise<Movie[]> {
    return processMovies(
      await read(`/movies/year/${year}?${movieQuery(params)}`, () =>
        savedData.movies(params, compare("year", year, params?.mod)),
      ),
    );
  },

  async getMovieByRating(rating?: number, params?: {
    type?: string;
    skip?: number;
    limit?: number;
    mod?: string;
    include_invalid_posters?: boolean;
  }): Promise<Movie[]> {
    return processMovies(
      await read(`/movies/rating/${rating}?${movieQuery(params)}`, () =>
        savedData.movies(params, compare("rating", rating, params?.mod)),
      ),
    );
  },

  async getMovieById(movieId: string): Promise<Movie> {
    const movie = await read(`/movies/${movieId}`, () =>
      savedData.movieById(movieId),
    );
    return processMovies([movie])[0];
  },

  async getMovieByGenre(genre: string, params?: {
    type?: string;
    skip?: number;
    limit?: number;
    include_invalid_posters?: boolean;
  }): Promise<Movie[]> {
    return processMovies(
      await read(`/movies/genres/${encodeURIComponent(genre)}?${movieQuery(params)}`, () =>
        savedData.movies({ ...params, genre }),
      ),
    );
  },

  async getMovieGenres(): Promise<Array<string>> {
    return read("/movies/genres", savedData.genres);
  },

  async getMovieTypes(): Promise<Array<string>> {
    return read("/movies/types", savedData.types);
  }
};

export const commentService = {
  async fetchComments(movie_id: string, params?: any): Promise<Comment[]> {
    return read(`/comments/movie/${movie_id}?${toQuery(params)}`, () =>
      savedData.comments(movie_id),
    );
  },

  async postComment(
    movie_id: string,
    comment: { name: string; email: string; text: string },
  ): Promise<Comment> {
    const response = await fetch(`${API_BASE_URL}/comments/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ movie_id, ...comment }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      console.error("API Error:", response.status, errorText);
      throw new Error(
        `HTTP error! status: ${response.status}, message: ${errorText}`,
      );
    }
    return await response.json();
  },
};

function processMovies(movies: Movie[]): Movie[] {
  const defaultImg = "https://thumbs.dreamstime.com/b/film-real-25021714.jpg";

  return movies.map((movie) => {
    if (movie.poster && movie.valid_poster !== false) {
      return movie;
    } else {
      return {
        ...movie,
        poster: defaultImg,
      };
    }
  });
}
