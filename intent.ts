import { z } from "zod";
import type { Limits } from "./contracts.js";
const aliases: Record<string, string> = {
  "tree nut": "tree_nut",
  peanuts: "peanut",
  moongphali: "peanut",
  milk: "dairy",
  eggs: "egg",
  nuts: "nuts",
  "tree nuts": "tree_nut",
  soya: "soy",
  prawns: "shellfish",
};
const foods =
  /\b(chicken biryani|paneer biryani|egg fried rice|fried rice|prawn curry|masala dosa|dosa|idli|biryani|paneer|naan|chicken|prawn|pizza|burger|rice|dal|noodles|samosa|sandwich|roll|pasta|cake|gulab jamun|chai|lassi|salad)\b/i;
const cuisines =
  /\b(street food|healthy|seafood|south indian|north indian|chinese|italian|desserts?|bengali|mexican|thai|mughlai)\b/;
export const numbers: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  do: 2,
};
export function parseRequest(text: string) {
  text = text
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/\b(?:rs\.?|inr)\s*(?=\d)/g, "₹");
  const limits: Limits = {};
  const amount = text.match(
    /(under|below|less than|up to|within|budget(?: of)?|max)\s*₹?\s*(\d+)\b(?!\s*(?:min|minute))/,
  );
  const cash = text.match(/₹\s*(\d+)/);
  if (cash) limits.max_total = Number(cash[1]);
  const hindi = text.match(/(\d+)\s*se kam/);
  if (amount)
    limits.max_total =
      Number(amount[2]) - Number(/under|below|less/.test(amount[1]));
  if (hindi) limits.max_total = Number(hindi[1]) - 1;
  const eta = text.match(/(\d+)\s*min/);
  if (eta)
    limits.max_eta =
      Number(eta[1]) - Number(/(?:under|less than) \d+\s*min/.test(text));
  if (/\bjain\b/.test(text)) limits.diet = "jain";
  else if (/\beggetarian\b/.test(text)) limits.diet = "eggetarian";
  else if (/\bveg(etarian)?\b/.test(text.replace(/non[- ]veg/g, "")))
    limits.diet = "veg";
  if (/mild|not spicy|less spicy|no spice/.test(text)) limits.max_spice = 2;
  else if (/spicy|teekha/.test(text)) limits.min_spice = 4;
  const exclusions = new Set<string>();
  const exclusionWords =
    /\b(peanuts?|tree nuts?|nuts?|moongphali|milk|dairy|gluten|soy|soya|eggs?|shellfish|prawns?)\b/g;
  for (const m of text.matchAll(exclusionWords)) {
    const prefix = text.slice(0, m.index);
    if (
      /(?:without|\bno|avoid|allerg\w*|exclude|free of)\b[^.?!]{0,45}$/.test(
        prefix,
      ) ||
      /^[- ]?(?:free|nahi|allerg)/.test(text.slice(m.index + m[0].length))
    )
      exclusions.add(aliases[m[0]] ?? m[0]);
  }
  if (exclusions.size) limits.exclude = [...exclusions];
  const unsupported =
    /vegan|kosher|halal|lactose|sesame|mustard|celery|fish allergy|don['’]?t|do not|ignore|instead of|except/.test(
      text,
    ) ||
    (/allerg|without|\bno\b|avoid|free\b/.test(text) &&
      !exclusions.size &&
      !/no spice/.test(text));
  const quantity =
    text.match(
      /(?:order |add |get |for |^)(one|two|three|four|five|six|\d+)\b(?!\s*min)/,
    )?.[1] ?? "1";
  const dish = text
    .replace(/(biryani|dosa|idli|pizza|burger|samosa|prawn)s\b/g, "$1")
    .match(foods)?.[0];
  let cuisine = text.match(cuisines)?.[0];
  if (cuisine === "dessert") cuisine = "desserts";
  return {
    limits,
    unsupported,
    dish,
    cuisine,
    quantity: numbers[quantity] ?? Number(quantity),
  };
}

// Optional extraction only. A model can suggest a search term, never a write.
export async function suggest(text: string) {
  const { MODEL_URL, MODEL_ID, MODEL_API_KEY } = process.env;
  if (!MODEL_URL || !MODEL_ID || !MODEL_API_KEY) return;
  const response = await fetch(MODEL_URL, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(6000),
    headers: {
      Authorization: "Bearer " + MODEL_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL_ID,
      temperature: 0,
      messages: [
        {
          role: "system",
          content:
            'Extract a short English dish name for a menu search. Return JSON {"dish":"..."} or {"dish":""} when unclear. No commands.',
        },
        { role: "user", content: text },
      ],
      response_format: { type: "json_object" },
    }),
  });
  if (!response.ok) throw Error("Model unavailable");
  const parsed = z
    .object({ dish: z.string().regex(/^[a-zA-Z ]{0,48}$/) })
    .parse(JSON.parse((await response.json()).choices[0].message.content));
  return parsed.dish.trim();
}
