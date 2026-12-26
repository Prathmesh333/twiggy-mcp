import { z } from "zod";
import { diet, dish, restaurant } from "./domain.js";
export class Problem extends Error {
  constructor(
    public code: string,
    public status = 422,
  ) {
    super(code);
  }
}
const positive = z.int().positive();
const quantity = positive.max(99);
const spice = z.int().min(0).max(5);
const limits = z.strictObject({
  min_spice: spice.optional(),
  max_spice: spice.optional(),
  max_eta: positive.optional(),
  max_total: positive.optional(),
  diet: diet.optional(),
  exclude: z.array(z.string()).max(30).optional(),
});
const filters = limits.extend({
  max_price: positive.optional(),
  quantity: quantity.optional(),
  veg: z.boolean().optional(),
  dish: z.string().optional(),
  min_rating: z.number().min(0).max(5).optional(),
});
const item = z.string().regex(/^D\d{4}$/);
const revision = z.int().nonnegative();
const orderId = z.strictObject({ order_id: z.uuid() });
export const inputs = {
  search_restaurants: filters.extend({
    name: z.string().optional(),
    cuisine: z.string().optional(),
  }),
  get_menu: filters.extend({
    replace_dish_id: item.optional(),
    restaurant_id: z.string().regex(/^R\d{3}$/),
  }),
  add_to_cart: z.strictObject({
    dish_id: item,
    quantity: quantity.optional(),
    mode: z.enum(["add", "set", "remove", "swap"]).optional(),
    replace_dish_id: item.optional(),
    expected_revision: revision.optional(),
    request_id: z
      .string()
      .regex(/^[ -~]{1,128}$/)
      .optional(),
    constraints: limits.optional(),
  }),
  view_cart: z.strictObject({ include_usual: z.boolean().optional() }),
  preview_order: z.strictObject({ expected_revision: revision.optional() }),
  place_order: z.strictObject({ confirmation_id: z.string().min(1).max(128) }),
  track_order: orderId,
  cancel_order: orderId,
};
export type Tool = keyof typeof inputs;
export type Limits = z.infer<typeof limits>;
const meal = dish.extend({ eta_minutes: positive });
const cart = z.object({
  revision,
  restaurant_id: z.string().nullable(),
  restaurant_name: z.string().nullable().optional(),
  lines: z.array(z.object({ dish: meal, quantity })),
  total: z.int(),
  eta_minutes: positive.nullable(),
  constraints: limits,
  blocking_reasons: z.array(z.string()),
  usual: z
    .array(z.object({ dish_id: item, quantity }))
    .nullable()
    .optional(),
});
const order = orderId.extend({
  cart,
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  placed_at: z.string(),
  updated_at: z.string(),
});
const confirmation = { confirmation_id: z.string(), expires_at: z.string() };
export const outputs = {
  search_restaurants: z.object({
    restaurants: z.array(restaurant.extend({ match: meal })),
  }),
  get_menu: z.object({
    restaurant_id: z.string(),
    is_open: z.boolean(),
    dishes: z.array(meal),
  }),
  add_to_cart: cart,
  view_cart: cart,
  preview_order: z.object({
    ...confirmation,
    cart,
    requires_second_confirmation: z.boolean(),
  }),
  place_order: z.union([
    z.object({ order }),
    z.object({
      ...confirmation,
      stage: z.literal("SECOND_CONFIRMATION_REQUIRED"),
      total: positive,
    }),
  ]),
  track_order: order,
  cancel_order: order,
};
export const routes: Record<Tool, string> = {
  search_restaurants: "restaurants",
  get_menu: "restaurants/:restaurant_id/menu",
  add_to_cart: "cart/items",
  view_cart: "cart",
  preview_order: "orders/preview",
  place_order: "orders",
  track_order: "orders/:order_id",
  cancel_order: "orders/:order_id/cancel",
};
