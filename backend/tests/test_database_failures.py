"""A database outage must answer 500, which the site treats as "use the saved movies"."""

import httpx
import pytest
import pytest_asyncio
from motor.motor_asyncio import AsyncIOMotorClient

from backend.api.main import create_app
from backend.core.database import DatabaseManager
from backend.services.movie_service import MovieService

ID = "573a1390f29313caabcd42e8"


@pytest_asyncio.fixture
async def client(monkeypatch):
    unreachable = AsyncIOMotorClient("mongodb://127.0.0.1:1", serverSelectionTimeoutMS=50)
    monkeypatch.setattr(DatabaseManager, "_client", unreachable)
    monkeypatch.setattr(MovieService, "_genres_cache", None)
    monkeypatch.setattr(MovieService, "_types_cache", None)
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    unreachable.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path",
    [
        "/movies/",
        "/movies/?search=matrix",
        "/movies/?minRating=8",
        f"/movies/{ID}",
        "/movies/genres",
        "/movies/genres/Drama",
        "/movies/types",
        "/movies/year/2000",
        "/movies/rating/8",
        f"/comments/movie/{ID}",
    ],
)
async def test_outage_is_a_server_error(client, path):
    response = await client.get(path, headers={"Origin": "http://localhost:3000"})

    assert response.status_code == 500
    assert response.json() == {"detail": "Database operation failed"}
    assert "access-control-allow-origin" in response.headers


@pytest.mark.asyncio
async def test_outage_does_not_leave_an_empty_genre_list_in_the_cache(client):
    await client.get("/movies/genres")

    assert MovieService._genres_cache is None


@pytest.mark.asyncio
async def test_comments_for_a_malformed_movie_id_are_not_found(client):
    response = await client.get("/comments/movie/not-an-id")

    assert response.status_code == 404
