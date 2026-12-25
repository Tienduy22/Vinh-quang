import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2),
  value = (k) => args[args.indexOf(k) + 1];
const id = args.includes("--db-id") ? value("--db-id") : "";
if (
  !/^[a-f0-9-]{36}$/i.test(id) ||
  id === "00000000-0000-0000-0000-000000000000"
)
  throw new Error(
    "Usage: pnpm chatbot:setup --db-id <actual D1 UUID> [--index vinhquang-chatbot-kb]",
  );
const index = args.includes("--index")
  ? value("--index")
  : "vinhquang-chatbot-kb";
if (!/^[a-z0-9-]+$/.test(index)) throw new Error("Invalid index name");
let config = readFileSync("wrangler.jsonc", "utf8");
if (config.includes('"binding": "CHATBOT_DB"'))
  throw new Error(
    "CHATBOT_DB already configured. Edit wrangler.jsonc to update it.",
  );
config = config.replace(
  '"d1_databases": [',
  '"d1_databases": [\n' +
    JSON.stringify(
      {
        binding: "CHATBOT_DB",
        database_name: "vinhquang-chatbot-db",
        database_id: id,
        migrations_dir: "./migrations/chatbot",
      },
      null,
      2,
    ) +
    ",",
);
config = config.replace(
  '"vars": {',
  `"ai": {"binding":"AI"},\n"vectorize": [{"binding":"CHATBOT_VECTOR","index_name":"${index}"}],\n"vars": {`,
);
writeFileSync("wrangler.jsonc", config);
console.log(
  "Bindings configured. Apply migrations and set secrets before enabling CHATBOT_ENABLED. See docs/chatbot/SETUP.md.",
);
