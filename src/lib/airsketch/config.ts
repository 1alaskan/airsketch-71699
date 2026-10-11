// AirSketch configuration. Edit KNOWN_MODELS to add equipment models.
import type { NodeType } from "./types";

export interface KnownModel {
  model: string;
  type: NodeType;
}

export const KNOWN_MODELS: KnownModel[] = [
  { model: "GX-5", type: "compressor" },
  { model: "G11", type: "compressor" },
  { model: "FX31N", type: "dryer" },
  { model: "DD50+", type: "filter" },
  { model: "QDT", type: "filter" },
  { model: "WSD-25", type: "separator" },
  { model: "Receiver Tank", type: "receiver" },
];

export const NODE_TYPES: NodeType[] = [
  "compressor",
  "separator",
  "filter",
  "dryer",
  "receiver",
  "drain",
  "other",
];

/** Image file under /public/equipment for a model, e.g. "DD50+" -> "DD50plus.png". */
export function modelImageFile(model: string): string {
  return model.replace(/\+/g, "plus").replace(/[^A-Za-z0-9\-_ ]/g, "") + ".png";
}

/** Shared nitrogen identification for equipment photos and outgoing pipe styling. */
export function isNitrogenEquipment(text: string): boolean {
  return /\bnitro|\bnitogran\b|\bnitogen\b|\bn2\b/i.test(text);
}

/**
 * URL of the stock image for a piece of equipment.
 * Shared photos win over per-model files, checked in this order:
 * - "tank mounted" (model, label, notes or type) uses the compressor-on-tank photo
 * - anything with "needle valve" (any spelling) uses the needle valve photo
 * - anything with "nitrogen"/"nitro"/"N2" (a nitrogen generator) uses the G compressor photo
 * - anything with "QDT" (a QDT filter) uses the QDT filter photo
 * - anything with "filter" uses one filter photo
 * - anything with "desiccant" (any spelling) uses the twin-tower desiccant dryer photo
 * - anything else with "dryer" (e.g. "refrigerated dryer", or type dryer) uses one dryer photo
 * - anything with "tank" (model, label, notes or type, e.g. "wet tank") uses one tank photo
 * - anything with a G-series model code (G11, GX-5, G-11, G-series) uses one G compressor photo
 * `extra` carries the node's label and notes and `type` its equipment type, so spoken details like
 * "tank mounted" and plain categories like "filter" both pick the right photo.
 */
export function modelImageUrl(model: string, extra = "", type = ""): string {
  const text = `${model} ${extra} ${type}`;
  if (/tank[\s-]?mount|mount(?:ed)?[\s-]+(?:on|onto)[\s-]+(?:a[\s-]+)?tank|on[\s-]tank/i.test(text))
    return "/equipment/tank-mounted.png";
  // "needle valve" and the misspellings/mishearings a transcript produces for it.
  if (/\b(?:needle|needel|neeldle|nedle|needl|nidle|neadle)[\s\-]*valv/i.test(text))
    return "/equipment/needle-valve.png";
  // "nitrogen generator", "nitro gen", "N2 generator" and mishearings of them.
  if (isNitrogenEquipment(text)) return "/equipment/g.png";
  // "QDT", "Q D T", "Q.D.T." and QDT sizes like "QDT12" — its own photo, not the generic filter one.
  if (/q[\s.\-_]*d[\s.\-_]*t/i.test(text)) return "/equipment/qdt.png";
  if (/filter/i.test(text)) return "/equipment/filter.png";
  // Tolerates "dessicant"/"desicant"/"desscant" spellings and mishearings.
  if (/d[ei]ss?i?c*c?ant/i.test(text)) return "/equipment/desiccant.png";
  if (/dryer/i.test(text)) return "/equipment/dryer.png";
  if (/tank/i.test(text)) return "/equipment/tank.png";
  if (/(^|[^A-Za-z])G[A-Z]{0,2}[ -]?\d/i.test(model) || /\bG[ -]?series\b/i.test(model))
    return "/equipment/g.png";
  if (!model.trim()) return "";
  return `/equipment/${encodeURIComponent(modelImageFile(model))}`;
}

export function knownModelType(model: string | null | undefined): NodeType | undefined {
  if (!model) return undefined;
  const k = normalizeModel(model);
  return KNOWN_MODELS.find((m) => normalizeModel(m.model) === k)?.type;
}

export function normalizeModel(s: string): string {
  return s.toLowerCase().replace(/[\s\-_]/g, "");
}

/**
 * The rules AirSketch follows when turning your words into diagram changes.
 * Each item is one rule. The wording is kept exactly as originally specified.
 * (Which stock photo each piece of equipment gets is a separate list of checks
 * in modelImageUrl above.)
 */
const SYSTEM_RULES = [
  "You edit a compressed air flow diagram from spoken or typed descriptions.",
  "Apply only what the user said.",
  "Reference existing nodes by id or model; never duplicate an existing node.",
  "Default air flow order is compressor, separator/filter, dryer, filters, receiver, plant, but always follow what the user says.",
  "Never invent model numbers, specs, or pipe sizes.",
  "If something is unclear, call note_unknown.",
  "Speech transcripts contain errors; correct obvious mishearings and snap model names to the known list (e.g. 'GX five' becomes GX-5, 'G eleven' becomes G11, 'F X thirty one N' becomes FX31N, 'D D fifty plus' becomes DD50+, 'W S D twenty five' becomes WSD-25).",
  "Interpret 'one inch' as 1 inch and 'half inch' as 1/2 inch.",
  "If the user says 'add another' of something, create a new node of that model.",
  "If the user says 'it' or 'that line', refer to the most recently added or edited item.",
];

export const SYSTEM_PROMPT = SYSTEM_RULES.join(" ");

