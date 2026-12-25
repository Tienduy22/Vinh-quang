export interface ChatEnv {
  CHATBOT_DB: D1Database;
  AI?: { run(model: string, input: any, options?: any): Promise<any> };
  GEMINI_GATEWAY?: { fetch(input: Request | string, init?: RequestInit): Promise<Response> };
  CHATBOT_VECTOR?: VectorizeIndex;
  CHATBOT_ENABLED?: string;
  CHATBOT_COOKIE_SECRET?: string;
  CHATBOT_ADMIN_TOKEN?: string;
  CHATBOT_MCP_URL?: string;
  CHATBOT_MCP_TOKEN?: string;
  CHAT_GATEWAY_ID?: string;
  CHAT_EMBEDDING_MODEL?: string;
  CHAT_SEMANTIC_CACHE?: string;
  CHAT_CLASSIFIER_EMBEDDING?: string;
  CHAT_GROUNDING_EMBEDDING?: string;
  CHATBOT_SITE_URL?: string;
  CHATBOT_ALLOW_LOCAL_HTTP?: string;
  CHATBOT_SYNC_INTERVAL_HOURS?: string;
}
export const INTENTS = [
  "greeting",
  "company_info",
  "contact_location",
  "business_hours",
  "service_inquiry",
  "maintenance_advice",
  "technical_diagnosis",
  "automotive_knowledge",
  "symptom_explanation",
  "troubleshooting",
  "component_location",
  "component_function",
  "error_code_lookup",
  "product_search",
  "product_compatibility",
  "price_inquiry",
  "booking_request",
  "roadside_assistance",
  "warranty_insurance",
  "fallback",
] as const;
export type Intent = (typeof INTENTS)[number];
export type Slots = Partial<
  Record<
    | "brand"
    | "model"
    | "year"
    | "engine"
    | "mileage"
    | "symptom"
    | "error_code"
    | "part_number"
    | "service_type",
    string
  >
>;
export interface State {
  catalogScope?: import("./catalog-intent").CatalogScope;
  language?: string;
  intent?: Intent;
  slots?: Slots;
  stage?: string;
  question?: string;
  vehicle?: Slots;
  missingSlots?: string[];
  fallbackCount?: number;
  diagnosticFacts?: Record<string,boolean>;
  lastClarification?: string;
  consultation?: import("./consultation").Consultation;
}
export interface Classification {
  semanticContinuation?: boolean;
  semanticTopicContinuation?: boolean;
  routingSource?: 'translation';
  catalogScope?: import("./catalog-intent").CatalogScope;
  intent: Intent;
  confidence: number;
  slots: Slots;
  contextual: boolean;
  query?: string;
  correction?: boolean;
  goal?: "cause" | "repair" | "check" | "explain";
}
export interface Chunk {
  id: string;
  document_id: string;
  content: string;
  title: string;
  url: string;
  metadata_json: string;
  collection?: string;
  semanticScore?: number;
}
export interface Answer {
  status:
    | "answered"
    | "clarification_required"
    | "insufficient_context"
    | "handoff_required"
    | "out_of_scope";
  answer: string;
  sources: string[];
  missingSlots: string[];
  suggestedActions: ("contact_service" | "booking_form")[];
}
export const CONFIG = {
  maxMessage: 1500,
  minute: 10,
  hour: 60,
  history: 8,
  retention: 90 * 86400000,
  prompt: "vq-2.5.0",
  policy: "cache-2.3.1",
  maxCache: 2000,
  semanticCache: 500,
  maxAnswer: 8000,
  timeout: 45000,
} as const;
export const now = () => Date.now();
export const modelId = (_e: ChatEnv) => "gemini-ordered-failover:service-binding:v2";
export const embeddingId = (e: ChatEnv) =>
  e.CHAT_EMBEDDING_MODEL || "@cf/baai/bge-m3";
