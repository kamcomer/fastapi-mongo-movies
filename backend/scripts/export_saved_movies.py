"""
Build the saved copy of the movie data that ships with the frontend.

The frontend falls back to these files when the API is asleep or unreachable
(see frontend/src/services/api.ts). The source is MongoDB's official sample
dataset, the same one the live database is loaded from, so movie ids match:

    curl -O https://atlas-education.s3.amazonaws.com/sampledata.archive
    cd backend && uv run python -m backend.scripts.export_saved_movies ../sampledata.archive

Movies listed in broken_posters.json are left out because their poster links
no longer load. Add ids there if more of them break.
"""

import argparse
import heapq
import json
import struct
from collections.abc import Iterator
from pathlib import Path
from typing import Any, BinaryIO

import bson

ARCHIVE_MAGIC = 0x8199E26D
TERMINATOR = -1

BROKEN_POSTERS = Path(__file__).with_name("broken_posters.json")
OUTPUT_DIR = Path(__file__).resolve().parents[2] / "frontend" / "public" / "saved"

MOVIE_COUNT = 800
MIN_PER_GENRE = 24
COMMENTS_PER_MOVIE = 3

MOVIE_FIELDS = (
    "title",
    "plot",
    "fullplot",
    "genres",
    "cast",
    "directors",
    "writers",
    "countries",
    "year",
    "runtime",
    "type",
    "poster",
    "imdb",
)


def _read_document(stream: BinaryIO, wanted: bool = True) -> dict[str, Any] | None:
    """Read one BSON document, or None at a section terminator."""
    (length,) = struct.unpack("<i", stream.read(4))
    if length == TERMINATOR:
        return None
    if not wanted:
        stream.seek(length - 4, 1)
        return {}
    return bson.decode(struct.pack("<i", length) + stream.read(length - 4))


def read_archive(path: Path, namespaces: set[str]) -> Iterator[tuple[str, dict[str, Any]]]:
    """Yield (namespace, document) for the wanted collections of a mongodump archive."""
    with path.open("rb") as stream:
        (magic,) = struct.unpack("<I", stream.read(4))
        if magic != ARCHIVE_MAGIC:
            raise ValueError(f"{path} is not an uncompressed mongodump archive")

        # Prelude: the archive header, then one metadata document per collection.
        while _read_document(stream) is not None:
            pass

        while stream.peek(1):
            header = _read_document(stream)
            namespace = f"{header['db']}.{header['collection']}"
            wanted = namespace in namespaces
            while (document := _read_document(stream, wanted)) is not None:
                if wanted:
                    yield namespace, document


def _votes(movie: dict[str, Any]) -> int:
    votes = (movie.get("imdb") or {}).get("votes")
    return votes if isinstance(votes, int) else 0


def select_movies(movies: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Pick the best-known movies, topped up so that every genre has a full page."""
    ranked = sorted(movies, key=lambda movie: (-_votes(movie), str(movie["_id"])))
    # The dataset lists a few movies twice under different ids.
    unique: dict[Any, dict[str, Any]] = {}
    for movie in ranked:
        unique.setdefault(movie["imdb"]["id"], movie)
    ranked = list(unique.values())

    selected = {movie["_id"]: movie for movie in ranked[:MOVIE_COUNT]}

    for genre in sorted({genre for movie in ranked for genre in movie["genres"]}):
        in_genre = [movie for movie in ranked if genre in movie["genres"]]
        for movie in in_genre[:MIN_PER_GENRE]:
            selected[movie["_id"]] = movie

    return [movie for movie in ranked if movie["_id"] in selected]


def _is_usable(movie: dict[str, Any], skip_ids: set[str]) -> bool:
    return bool(
        str(movie["_id"]) not in skip_ids
        and str(movie.get("poster", "")).startswith("https://")
        and movie.get("genres")
        and isinstance(movie.get("year"), int)
        and movie.get("runtime")
        and (movie.get("fullplot") or movie.get("plot"))
        and _votes(movie)
        and isinstance(movie["imdb"].get("rating"), int | float)
    )


def _saved_movie(movie: dict[str, Any]) -> dict[str, Any]:
    saved = {"_id": str(movie["_id"]), "valid_poster": True}
    saved.update({field: movie[field] for field in MOVIE_FIELDS if movie.get(field)})

    tomatoes = {
        source: {
            key: ratings[key] for key in ("rating", "numReviews") if ratings.get(key) is not None
        }
        for source in ("critic", "viewer")
        if (ratings := (movie.get("tomatoes") or {}).get(source))
    }
    if tomatoes:
        saved["tomatoes"] = tomatoes
    return saved


def _saved_comment(comment: dict[str, Any]) -> dict[str, Any]:
    # Emails are never shown, so they stay out of the public file.
    return {
        "_id": str(comment["_id"]),
        "movie_id": str(comment["movie_id"]),
        "name": comment["name"],
        "text": comment["text"],
        "date": comment["date"].isoformat(),
    }


def _write(name: str, data: Any) -> None:
    path = OUTPUT_DIR / name
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{path}: {len(data)} records, {path.stat().st_size / 1e6:.1f} MB")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    skip_ids = set(json.loads(BROKEN_POSTERS.read_text()))

    movies: list[dict[str, Any]] = []
    comments: list[dict[str, Any]] = []
    collections = {"sample_mflix.movies": movies, "sample_mflix.comments": comments}
    for namespace, document in read_archive(args.archive, set(collections)):
        collections[namespace].append(document)

    selected = select_movies([movie for movie in movies if _is_usable(movie, skip_ids)])

    by_movie: dict[Any, list[dict[str, Any]]] = {movie["_id"]: [] for movie in selected}
    for comment in comments:
        if comment["movie_id"] in by_movie:
            by_movie[comment["movie_id"]].append(comment)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    _write("movies.json", [_saved_movie(movie) for movie in selected])
    _write(
        "comments.json",
        [
            _saved_comment(comment)
            for movie_comments in by_movie.values()
            for comment in heapq.nlargest(
                COMMENTS_PER_MOVIE, movie_comments, key=lambda comment: comment["date"]
            )
        ],
    )


if __name__ == "__main__":
    main()
