CREATE VIRTUAL TABLE knowledge_fts USING fts5(chunk_id UNINDEXED,version UNINDEXED,title,entities,tags,excerpt,content,tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER chunks_delete AFTER DELETE ON knowledge_chunks BEGIN DELETE FROM knowledge_fts WHERE chunk_id=old.id; END;
