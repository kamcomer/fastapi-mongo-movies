"""The filters behind the movie lists, such as Top Rated and Recent."""

from unittest.mock import AsyncMock

import pytest

from backend.repositories.movie_repository import MovieRepository
from backend.schemas import MovieQuery


@pytest.fixture
def repository():
    repository = MovieRepository()
    repository._find_many = AsyncMock(return_value=[])
    return repository


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("filters", "expected"),
    [
        ({"min_rating": 8}, {"imdb.rating": {"$gte": 8}}),
        ({"min_rating": 0, "max_rating": 5.5}, {"imdb.rating": {"$gte": 0, "$lte": 5.5}}),
        ({"min_year": 2000}, {"year": {"$gte": 2000}}),
        ({"max_year": 1950}, {"year": {"$lte": 1950}}),
        ({"year": 1999, "min_year": 2000}, {"year": 1999}),
        ({"min_rating": None, "min_year": None}, {}),
    ],
)
async def test_search_movies_ranges(repository, filters, expected):
    await repository.search_movies(include_invalid_posters=True, **filters)

    assert repository._find_many.call_args.args[0] == expected


def test_query_reads_the_names_the_frontend_sends():
    query = MovieQuery.model_validate(
        {"minRating": "8", "maxRating": "9.5", "minYear": "2000", "maxYear": "2010"}
    )

    assert (query.min_rating, query.max_rating) == (8, 9.5)
    assert (query.min_year, query.max_year) == (2000, 2010)


@pytest.mark.asyncio
async def test_unchecked_posters_are_included_by_default(repository):
    await repository.search_movies()

    assert repository._find_many.call_args.args[0] == {
        "poster": {"$exists": True},
        "valid_poster": {"$ne": False},
    }
