-- Руками (T-055): ассистент на бесплатном облаке не падает «модели сейчас недоступны». У Groq 8 000 токенов в минуту
-- на каждую модель (x-ratelimit-limit-tokens живого ответа 2026-12-02), шаг агента — 2,6–4 тыс. входа: вопрос с
-- инструментами съедает минуту одной модели. Своя квота у openai/gpt-oss-20b — фоновые задачи уходят на неё, чат
-- получает её запасной. У Z.ai glm-4.7-flash часто 429 «overloaded» (код 1305), glm-4.5-flash в том же замере ответил
-- три раза из трёх с вызовом инструмента — второй запасной Z.ai. qwen/qwen3.8-27b в чат не ставится: у записи нет
-- возможности tools. Лимиты gpt-oss-20b — из заголовков x-ratelimit-* живого ответа (rpd 1000, tpm 8000), rpm и tpd —
-- как у gpt-oss-120b по таблице лимитов Groq. Цепочки текстовых задач задаются заново: правки админки по ним
-- сбрасываются к новым умолчаниям (в базе демо chat начинался с Z.ai — из-за этого Groq в чате не вызывался вовсе).
INSERT INTO "llm_models" ("id", "provider", "model_id", "cloud", "capabilities", "priority", "enabled", "context_tokens", "rpm", "tpm", "rpd", "tpd", "user_selectable") VALUES
  ('groq/openai/gpt-oss-20b', 'groq', 'openai/gpt-oss-20b', true, ARRAY['text', 'tools', 'structured'], 13, true, 131072, 30, 8000, 1000, 200000, true),
  ('zai/glm-4.5-flash', 'zai', 'glm-4.5-flash', true, ARRAY['text', 'tools', 'structured'], 22, true, 131072, NULL, NULL, NULL, NULL, true)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
DELETE FROM "llm_task_chains"
WHERE "task" IN ('chat', 'statement.columns', 'classify.category', 'classify.off-topic', 'law.topic', 'weekly.summary');
--> statement-breakpoint
-- Чат — лучшая модель первой; фон — своя квота gpt-oss-20b, чтобы не отнимать минуту у чата.
INSERT INTO "llm_task_chains" ("task", "model_id", "position") VALUES
  ('chat', 'groq/openai/gpt-oss-120b', 1), ('chat', 'groq/openai/gpt-oss-20b', 2), ('chat', 'zai/glm-4.7-flash', 3),
  ('chat', 'zai/glm-4.5-flash', 4), ('chat', 'llama/qwen3.5-4b', 5),
  ('statement.columns', 'groq/openai/gpt-oss-120b', 1), ('statement.columns', 'groq/openai/gpt-oss-20b', 2),
  ('statement.columns', 'zai/glm-4.7-flash', 3), ('statement.columns', 'zai/glm-4.5-flash', 4), ('statement.columns', 'llama/qwen3.5-4b', 5),
  ('classify.category', 'groq/openai/gpt-oss-20b', 1), ('classify.category', 'groq/openai/gpt-oss-120b', 2),
  ('classify.category', 'zai/glm-4.5-flash', 3), ('classify.category', 'zai/glm-4.7-flash', 4), ('classify.category', 'llama/qwen3.5-4b', 5),
  ('classify.off-topic', 'groq/openai/gpt-oss-20b', 1), ('classify.off-topic', 'groq/openai/gpt-oss-120b', 2),
  ('classify.off-topic', 'zai/glm-4.5-flash', 3), ('classify.off-topic', 'zai/glm-4.7-flash', 4), ('classify.off-topic', 'llama/qwen3.5-4b', 5),
  ('law.topic', 'groq/openai/gpt-oss-20b', 1), ('law.topic', 'groq/openai/gpt-oss-120b', 2),
  ('law.topic', 'zai/glm-4.5-flash', 3), ('law.topic', 'zai/glm-4.7-flash', 4), ('law.topic', 'llama/qwen3.5-4b', 5),
  ('weekly.summary', 'groq/openai/gpt-oss-20b', 1), ('weekly.summary', 'groq/openai/gpt-oss-120b', 2),
  ('weekly.summary', 'zai/glm-4.5-flash', 3), ('weekly.summary', 'zai/glm-4.7-flash', 4), ('weekly.summary', 'llama/qwen3.5-4b', 5);
