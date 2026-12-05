import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

dayjs.extend(customParseFormat);

const SUPPORTED_DATE_FORMATS = [
  "YYYY-MM-DD",
  "DD-MM-YYYY",
  "MM/DD/YYYY",
  "DD/MM/YYYY",
  "DD MMM YYYY",
  "D MMM YYYY",
  "DD MMMM YYYY",
  "D MMMM YYYY",
];

function getOrdinalSuffix(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return "th";
  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

/**
 * Formats an event start date as an ordinal date string (e.g. "8th January 2026").
 */
export function formatOrdinalEventDate(dateInput?: string | Date | null): string {
  if (!dateInput) return "";

  let parsed =
    typeof dateInput === "string"
      ? dayjs(dateInput.trim(), SUPPORTED_DATE_FORMATS, true)
      : dayjs(dateInput);

  if (!parsed.isValid()) {
    parsed = dayjs(dateInput);
  }
  if (!parsed.isValid()) return "";

  const day = parsed.date();
  return `${day}${getOrdinalSuffix(day)} ${parsed.format("MMMM YYYY")}`;
}

/**
 * Returns "(at the venue on <ordinal date> only)" when a valid start date is provided,
 * or "(at the venue only)" otherwise.
 */
export function getAccommodationVenueNote(startDate?: string | Date | null): string {
  const formattedDate = formatOrdinalEventDate(startDate);
  return formattedDate ? `(at the venue on ${formattedDate} only)` : "(at the venue only)";
}

/**
 * Returns the full invoice/summary label for additional overnight accommodation charges.
 */
export function getAccommodationChargeLabel(startDate?: string | Date | null): string {
  return `Additional Overnight Accommodation Charges\n${getAccommodationVenueNote(startDate)} :`;
}

/**
 * Checks whether overnight accommodation should be shown for the current date
 * based on the `general.available_date` setting (visible on/before that date, hidden after).
 */
export function isAccommodationAvailable(availableDate?: string | Date | null): boolean {
  if (!availableDate) return true;
  const raw = typeof availableDate === "string" ? availableDate.trim() : availableDate;
  if (!raw) return true;

  let parsed =
    typeof raw === "string"
      ? dayjs(raw, SUPPORTED_DATE_FORMATS, true)
      : dayjs(raw);

  if (!parsed.isValid()) {
    parsed = dayjs(raw);
  }
  if (!parsed.isValid()) return true;

  return !dayjs().startOf("day").isAfter(parsed, "day");
}

/**
 * Resolves overnight accommodation charges from explicit booking/transaction fields,
 * falling back to `(totalAmount - ticketSum)` when line items are present and total exceeds ticket prices.
 */
export function resolveAccommodationCharges(
  explicitCharges: unknown,
  totalAmount?: unknown,
  tickets?: Array<{ price?: unknown; quantity?: unknown; totalPrice?: unknown }> | null
): number {
  const parsedExplicit = Number(String(explicitCharges ?? 0).replace(/[^\d.]/g, "")) || 0;
  if (parsedExplicit > 0) return parsedExplicit;
  if (!Array.isArray(tickets) || tickets.length === 0) return 0;

  const parsedTotal = Number(String(totalAmount ?? 0).replace(/[^\d.]/g, "")) || 0;
  const ticketSum = tickets.reduce((sum, t) => {
    if (t?.totalPrice !== undefined && t?.totalPrice !== null && String(t.totalPrice).trim() !== "") {
      return sum + (Number(String(t.totalPrice).replace(/[^\d.]/g, "")) || 0);
    }
    return sum + (Number(t?.price || 0) * Number(t?.quantity || 1));
  }, 0);

  return parsedTotal > ticketSum + 0.01 ? Number((parsedTotal - ticketSum).toFixed(2)) : 0;
}
