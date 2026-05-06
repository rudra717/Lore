from worker.ingestion.chunker import chunk_text


def test_short_text_returns_single_chunk():
    chunks = chunk_text(
        "The Trevi Fountain is in Rome.", target_tokens=500, overlap_tokens=50
    )
    assert len(chunks) == 1


def test_long_text_splits_with_overlap():
    text = " ".join(["word"] * 2000)
    chunks = chunk_text(text, target_tokens=500, overlap_tokens=50)
    assert len(chunks) >= 4
    assert any(word in chunks[1] for word in chunks[0].split()[-5:])


def test_chunks_are_strings():
    chunks = chunk_text("a b c d e " * 200, target_tokens=20, overlap_tokens=2)
    assert all(isinstance(c, str) for c in chunks)


def test_empty_text_returns_empty_list():
    assert chunk_text("", target_tokens=500, overlap_tokens=50) == []
