// JSON Schemas for structured outputs (Claude uses them natively; DeepSeek gets them in the prompt).
// Rules: every object sets `required` for all keys and `additionalProperties: false`.

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const bool = { type: "boolean" } as const;
const strArr = { type: "array", items: str } as const;

function obj(properties: Record<string, unknown>) {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

export const briefSchema = obj({
  destination: str,
  country: str,
  centerLat: num,
  centerLng: num,
  startDate: str,
  endDate: str,
  travelers: str,
  interests: strArr,
  pace: str,
  budget: str,
  transport: str,
  stayArea: str,
  notes: str,
  currency: str,
  origin: str,
  adults: num,
  getThere: str,
});

export const chatSchema = obj({
  reply: str,
  questions: {
    type: "array",
    items: obj({ id: str, question: str, options: strArr, allowMultiple: bool }),
  },
  ready: bool,
  brief: briefSchema,
});

export const recommendSchema: any = obj({
  intro: str,
  categories: { type: "array", items: obj({ id: str, name: str }) },
  items: {
    type: "array",
    items: obj({
      id: str,
      name: str,
      localName: str,
      category: str,
      why: str,
      details: obj({ what: str, how: str, when: str, cost: str, transport: str, tips: str }),
      durationHours: num,
      timeOfDay: { type: "string", enum: ["morning", "daytime", "evening", "lunch", "dinner", "anytime"] },
      availableFrom: str,
      availableTo: str,
      closedWeekdays: { type: "array", items: { type: "integer" } },
      booking: str,
      costPerPerson: num,
      area: str,
      isDayTrip: bool,
      travelHoursFromCenter: num,
      searchQuery: str,
      approxLat: num,
      approxLng: num,
      address: str,
      priceText: str,
      website: str,
      bookingUrl: str,
    }),
  },
});

export const planSchema = obj({
  verdict: { type: "string", enum: ["很轻松", "刚刚好", "有点赶", "太满了"] },
  summary: str,
  days: {
    type: "array",
    items: obj({
      date: str,
      title: str,
      overnight: str,
      items: { type: "array", items: obj({ id: str, start: str, end: str, note: str }) },
    }),
  },
  unplaced: { type: "array", items: obj({ id: str, reason: str }) },
  warnings: strArr,
  tips: strArr,
});

/** "Now" mode: a short outing from where the user is, plus a few alternatives to swap in. */
export const nowSchema = obj({
  title: str,
  intro: str,
  summary: str,
  categories: recommendSchema.properties.categories,
  items: recommendSchema.properties.items,
  route: { type: "array", items: obj({ id: str, start: str, end: str, note: str }) },
  tips: strArr,
});

const legSchema = obj({ kind: { type: "string", enum: ["flight", "train", "bus", "drive"] }, from: str, to: str, date: str, depart: str, arrive: str, carrier: str, number: str, duration: str, stops: num });

/** Getting there and back, plus where to stay. */
export const travelSchema = obj({
  originName: str,
  originCode: str,
  destName: str,
  destCode: str,
  options: { type: "array", items: obj({ title: str, mode: { type: "string", enum: ["flight", "train", "bus", "drive"] }, outbound: { type: "array", items: legSchema }, inbound: { type: "array", items: legSchema }, price: str, note: str }) },
  hotels: { type: "array", items: obj({ name: str, localName: str, area: str, why: str, pricePerNight: str, searchQuery: str, approxLat: num, approxLng: num }) },
  notes: str,
});
