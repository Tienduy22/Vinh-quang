import { readFileSync } from "node:fs";
const config = readFileSync("wrangler.jsonc", "utf8");
const expected = [
  "CHATBOT_DB",
  "CHATBOT_VECTOR",
  '"ai"',
  "CHATBOT_ENABLED",
];
const missing = expected.filter((x) => !config.includes(x));
if (missing.length) {
  console.error("Missing: " + missing.join(", ") + ". Run chatbot:setup.");
  process.exit(1);
}
console.log(
  "Chatbot configuration keys present. Gemini Service Binding must be checked in the target environment; production is not enabled yet.",
);
