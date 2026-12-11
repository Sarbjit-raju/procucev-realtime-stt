async def test_health(client):
    response = await client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


async def test_crud_flow(client):
    created = await client.post(
        "/api/transcriptions",
        json={"title": "Standup notes", "content": "नमस्ते team, deploy is ready"},
    )
    assert created.status_code == 201
    record = created.json()
    assert record["id"]
    assert record["title"] == "Standup notes"

    listed = await client.get("/api/transcriptions")
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert listed.json()["items"][0]["id"] == record["id"]

    fetched = await client.get(f"/api/transcriptions/{record['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["content"] == "नमस्ते team, deploy is ready"

    updated = await client.patch(
        f"/api/transcriptions/{record['id']}",
        json={"title": "Standup notes (edited)", "duration_seconds": 12.5},
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Standup notes (edited)"
    assert updated.json()["duration_seconds"] == 12.5

    deleted = await client.delete(f"/api/transcriptions/{record['id']}")
    assert deleted.status_code == 204

    missing = await client.get(f"/api/transcriptions/{record['id']}")
    assert missing.status_code == 404


async def test_search(client):
    await client.post("/api/transcriptions", json={"title": "Hindi demo", "content": "नमस्ते"})
    await client.post("/api/transcriptions", json={"title": "English demo", "content": "hello"})

    result = await client.get("/api/transcriptions", params={"search": "English"})
    assert result.status_code == 200
    payload = result.json()
    assert payload["total"] == 1
    assert payload["items"][0]["title"] == "English demo"


async def test_clear(client):
    await client.post("/api/transcriptions", json={"title": "temp"})
    cleared = await client.delete("/api/transcriptions")
    assert cleared.status_code == 204
    listed = await client.get("/api/transcriptions")
    assert listed.json()["total"] == 0


async def test_update_missing_returns_404(client):
    response = await client.patch("/api/transcriptions/does-not-exist", json={"title": "x"})
    assert response.status_code == 404
