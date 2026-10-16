// AirSketch configuration. Edit KNOWN_MODELS to add equipment models.
// Two rule lists live here: PHOTO_RULES (which photo each piece of equipment
// shows) and SYSTEM_RULES (how the AI turns your words into diagram changes).
import type { NodeType } from "./types";

export interface KnownModel {
  model: string;
  type: NodeType;
}

export const KNOWN_MODELS: KnownModel[] = [
  { model: "GA20FF", type: "compressor" },
  { model: "GX-5", type: "compressor" },
  { model: "G11", type: "compressor" },
  { model: "UD 50+", type: "dryer" },
  { model: "FX31N", type: "dryer" },
  { model: "DD50+", type: "filter" },
  { model: "QDT", type: "filter" },
  { model: "WSD-25", type: "separator" },
  { model: "Tank", type: "receiver" },
  { model: "To customer", type: "customer" },
];

/** Types the user can pick, in this order. separator/drain/other stay in the
 *  NodeType union only so older diagrams keep rendering. */
export const NODE_TYPES: NodeType[] = ["compressor", "receiver", "dryer", "desiccant", "filter", "nitrogen", "valve", "customer"];

/** Human-readable equipment type, as shown in pickers: "6 Nitrogen generator". */
export const TYPE_LABELS: Record<NodeType, string> = {
  compressor: "Compressor",
  separator: "Separator",
  filter: "Filter",
  dryer: "Refrigerated dryer",
  desiccant: "Desiccant dryer",
  nitrogen: "Nitrogen generator",
  receiver: "Tank",
  drain: "Drain",
  valve: "Valve",
  customer: "Customer",
  junction: "Junction",
  other: "Other",
};


/** Every tank — wet, dry or receiver — is simply modelled as "Tank". */
export const TANK_MODEL = "Tank";

/** "Tank mounted" describes a compressor standing on a tank, not a tank itself. */
const TANK_MOUNTED = /tank[\s-]?mount|mount(?:ed)?[\s-]+(?:on|onto)[\s-]+(?:a[\s-]+)?tank|on[\s-]tank/i;

/** True when a description makes the item a tank; a receiver is always one. */
export function isTankText(text: string): boolean {
  return !TANK_MOUNTED.test(text) && /\btank\b|\breceiv/i.test(text);
}

/** A capacity written into a tank's name, e.g. "70 Gallon Tank" or "500 gal receiver". */
const CAPACITY = /(\d+(?:[.,]\d+)?)\s*[-]?\s*(gallons?|gal\.?|liters?|litres?|l)\b/i;

/** The capacity phrase pulled out of a name, ready for the card's model line. */
export function tankCapacity(text: string): string | null {
  const m = text.match(CAPACITY);
  const unit = m?.[2]?.toLowerCase().replace(".", "") ?? "";
  if (!m || !unit) return null;
  const word = unit.startsWith("gallon") ? (unit === "gallons" ? "Gallons" : "Gallon") : unit === "gal" ? "Gallon" : unit.startsWith("liter") ? "Liter" : unit.startsWith("litre") ? "Litre" : "L";
  return `${m[1] ?? ""} ${word}`.trim();
}

/** A name with its capacity taken out, e.g. "70 Gallon Tank" -> "Tank". */
export function withoutCapacity(text: string): string {
  return text.replace(CAPACITY, " ").replace(/\s+/g, " ").trim();
}

/** Image file under /public/equipment for a model, e.g. "DD50+" -> "DD50plus.png". */
export function modelImageFile(model: string): string {
  return model.replace(/\+/g, "plus").replace(/[^A-Za-z0-9\-_ ]/g, "") + ".png";
}

/** Shared nitrogen identification for equipment photos and outgoing pipe styling. */
const NITROGEN_MATCH = /\bnitro|\bnitogran\b|\bnitogen\b|\bn2\b/i;

export function isNitrogenEquipment(text: string): boolean {
  return NITROGEN_MATCH.test(text);
}

export interface PhotoRule {
  /** Plain-language wording of the rule. */
  rule: string;
  /** What the equipment must be described as for this photo to be used. */
  match: RegExp;
  /** The photo used, under /public/equipment. */
  image: string;
  /** "text" checks the description; "model" and "type" check only that field. */
  where?: "text" | "model" | "type";
  /** True for photos much taller than wide, whose card gives them extra height. */
  tall?: boolean;
}

/**
 * Which stock photo each piece of equipment shows, checked top to bottom; the
 * first match wins. That is why "G11 tank mounted" stops at the first rule and
 * never reaches the G-series one, and why "wet tank" reaches the tank rule even
 * though it has no model number of its own.
 */
export const PHOTO_RULES: PhotoRule[] = [
  {
    rule: "A receiver is always a tank, even when its notes mention a tank-mounted compressor.",
    match: /^receiver$/i,
    image: "/equipment/tank.png",
    where: "type",
  },
  {
    rule: "An item whose model is Tank uses the tank photo, even when its description mentions tank mounting.",
    match: /^(?:(?:wet|dry|air|receiver)\s+)?tank$/i,
    image: "/equipment/tank.png",
    where: "model",
  },
  {
    rule: "Anything tank mounted (a compressor sitting on a receiver) uses the compressor-on-tank photo.",
    match: /tank[\s-]?mount|mount(?:ed)?[\s-]+(?:on|onto)[\s-]+(?:a[\s-]+)?tank|on[\s-]tank/i,
    image: "/equipment/tank-mounted.png",
  },
  {
    rule: "Anything piston (a piston compressor, from the Equipment panel or the description) uses the piston photo.",
    match: /\bpiston\b/i,
    image: "/equipment/piston.png",
    tall: true,
  },
  {
    rule: "A compressor always shows the compressor photo, even with no model and no other hint.",
    match: /^compressor$/i,
    image: "/equipment/g.png",
    where: "type",
  },

  {
    rule: "Anything needle valve, however a voice transcript spells it, uses the needle valve photo.",
    match: /\b(?:needle|needel|neeldle|nedle|needl|nidle|neadle)[\s\-]*valv/i,
    image: "/equipment/needle-valve.png",
  },
  {
    rule: "Anything nitrogen (nitrogen generator, nitro gen, N2 generator) uses the G compressor photo.",
    match: NITROGEN_MATCH,
    image: "/equipment/g.png",
  },
  {
    rule: "Anything QDT (QDT, Q D T, QDT12) uses the QDT filter photo, not the general filter one.",
    match: /q[\s.\-_]*d[\s.\-_]*t/i,
    image: "/equipment/qdt.png",
  },
  {
    rule: "Anything filter uses the general filter photo.",
    match: /filter/i,
    image: "/equipment/filter.png",
  },
  {
    rule: "Anything desiccant dryer, however spelled, uses the twin-tower photo.",
    match: /d[ei]ss?i?c*c?ant/i,
    image: "/equipment/desiccant.png",
  },
  {
    rule: "Anything dryer (e.g. refrigerated dryer, FX31N) uses the dryer photo.",
    match: /dryer/i,
    image: "/equipment/dryer.png",
  },
  {
    rule: "Anything receiver — a receiver is always a tank — uses the tank photo.",
    match: /receiv|receaver|reseiver|receever/i,
    image: "/equipment/tank.png",
  },
  {
    rule: "Anything with tank in the description (receiver tank, wet tank, dry tank) uses the tank photo.",
    match: /tank/i,
    image: "/equipment/tank.png",
  },
  {
    rule: "Anything with G in the description uses the G compressor photo.",
    match: /g/i,
    image: "/equipment/g.png",
  },
];

/**
 * URL of the stock image for a piece of equipment: the first PHOTO_RULES match,
 * otherwise a per-model file like /equipment/GX-5.png, otherwise "" so the card
 * falls back to a drawn icon.
 * `extra` carries the node's label and notes and `type` its equipment type, so
 * spoken details like "tank mounted" and plain categories like "filter" count.
 */
export function modelImageUrl(model: string, extra = "", type = ""): string {
  const text = `${model} ${extra} ${type}`;
  for (const r of PHOTO_RULES) {
    const subject = r.where === "model" ? model : r.where === "type" ? type : text;
    if (r.match.test(subject)) return r.image;
  }
  if (!model.trim()) return "";
  return `/equipment/${encodeURIComponent(modelImageFile(model))}`;
}

/**
 * Whether a stock photo is much taller than it is wide. Such a photo fills a
 * square box only in height and looks small beside the squarer ones, so the
 * card gives it a taller picture box instead.
 */
export function photoIsTall(image: string): boolean {
  return PHOTO_RULES.some((r) => r.image === image && r.tall);
}

/** Every stock photo URL the cards can use: the rule photos plus per-model files. */
export function equipmentImageUrls(): string[] {
  const urls = new Set<string>(PHOTO_RULES.map((r) => r.image));
  for (const m of KNOWN_MODELS) {
    urls.add(`/equipment/${encodeURIComponent(modelImageFile(m.model))}`);
  }
  return [...urls];
}

/**
 * Warm the browser cache with every stock photo as soon as the app opens, so a
 * card never shows the fallback icon while a cold image request is in flight.
 */
export function preloadEquipmentImages(): void {
  if (typeof window === "undefined") return;
  for (const url of equipmentImageUrls()) {
    const img = new Image();
    img.src = url;
  }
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
 * (Which stock photo each piece of equipment gets is the PHOTO_RULES list above.)
 */
const SYSTEM_RULES = [
  "You edit a compressed air flow diagram from spoken or typed descriptions.",
  "Apply only what the user said.",
  "Reference existing nodes by id or model; never duplicate an existing node.",
  "Default air flow order is compressor, separator/filter, dryer, filters, receiver, customer, but always follow what the user says.",
  "The compressor should run into a wet tank first, unless it is a full feature machine. When a compressor feeds a dryer, filter, or customer and no wet tank exists yet, add a wet tank node (type receiver, label 'Wet tank') between the compressor and that equipment; do not do this for a full feature compressor (integrated dryer).",
  "A customer endpoint ('to customer', 'the customer', 'plant air') is equipment type 'customer' with label 'To customer' and model null. There is no automatic plant node — only add one when the user asks for it.",
  "The next tank after a wet tank is a dry tank: when a wet tank exists, label the downstream receiver tank 'Dry tank'.",
  "Any tank's model is just 'Tank' — never 'Receiver Tank'. When you add or rename a tank (wet tank, dry tank, receiver), set its model to exactly 'Tank'.",
  "A tank's size stays in its label, not its model: 'a 70 gallon tank' becomes label '70 Gallon Tank' with model 'Tank'; the card prints the size under the type.",
  "Never invent model numbers, specs, or pipe sizes.",
  "If something is unclear, call note_unknown.",
  "Speech transcripts contain errors; correct obvious mishearings and snap model names to the known list (e.g. 'G A twenty F F' becomes GA20FF, 'U D fifty plus' becomes UD 50+, 'GX five' becomes GX-5, 'G eleven' becomes G11, 'F X thirty one N' becomes FX31N, 'D D fifty plus' becomes DD50+, 'W S D twenty five' becomes WSD-25).",
  "Interpret 'one inch' as 1 inch and 'half inch' as 1/2 inch.",
  "If the user says 'add another' of something, create a new node of that model.",
"If the user says 'it' or 'that line', refer to the most recently added or edited item.",
  "Every piece of equipment has a number shown on its card. When the user refers to equipment by that number ('connect 3 to the tank', 'delete 2', 'the pipe into 4'), use the number as the node reference; numbers match the blue circle on the card.",
  "Inserting: 'after 6 add X' / 'after component 6 add X' means add X, connect 6 to X, and re-route any pipes that left 6 so they now leave X (delete_edge each old pipe from 6, then connect X to that same target with the same size). 'before 6 add X' is the mirror. Always make the change — do not call note_unknown just because no model was given; add the node with model null and a label like 'Nitrogen generator'.",
  "A needle valve (however spelled) is equipment type 'valve' with label 'Valve' and model null.",
"A nitrogen generator (also 'nitro gen', 'N2 generator', 'PSA generator') is equipment type 'nitrogen'.",
   "A refrigerated dryer is equipment type 'dryer'; a desiccant dryer is equipment type 'desiccant'. When the user just says 'dryer' without saying which kind, use type 'dryer'.",
   "A dotted line (also 'dashed line', 'future line', 'planned line', 'signal line') is a connection drawn as dots, not a real pipe: add one with connect using dashed true, and switch an existing line with set_line_style (style 'dotted', or style 'solid' to make it a real pipe again). Never invent a new node just because the word 'line' was used.",
];

export const SYSTEM_PROMPT = SYSTEM_RULES.join(" ");
