import type { AccountListItem } from "@kosht/contract";
import { parseMoney } from "@kosht/i18n";
import { LocalDate } from "@kosht/kernel";

const EXPENSE =
  /^(?:(?<prefix>\d{1,2}\.\d{1,2}(?:\.\d{4})?|сегодня|вчера)\s*,?\s+)?(?:я\s+)?потратил[аи]?(?=\s|$)/iu;
const AMOUNT =
  /(?<![\p{L}\d.,+-])([0-9]+(?:[ \u00a0\u202f][0-9]{3})*(?:[.,][0-9]{1,2})?)\s*(?:белорусских\s+)?(?:рубл(?:ь|я|ей)|руб\.?|BYN)(?!\p{L})/giu;
const PAYMENT =
  /(?<!\p{L})(?:с\s+карты|с\s+карточки|по\s+карте|со?\s+сч[её]та|картой|карточкой)(?!\p{L})/iu;
const DAY = /(?<![\p{L}\d.])(?:\d{1,2}\.\d{1,2}(?:\.\d{4})?|сегодня|вчера)(?![\p{L}\d.])/giu;
const COMPOUND =
  /[?;\n]|(?<!\p{L})(?:и|или|но|тоже|например|если|вместо|не|бы|ли|каждый)(?!\p{L})/iu;

export function expenseAmounts(text: string): RegExpMatchArray[] {
  return [...text.matchAll(AMOUNT)];
}

type ExpenseDetails =
  | { readonly error: "expenseDetails" | "expenseDateInvalid" | "expenseAccountUnknown" }
  | {
      readonly amountMinor: number;
      readonly date: LocalDate;
      readonly merchant: string;
      readonly account: string | undefined;
      readonly cardOnly: boolean;
    };

export function parseExpenseDate(
  value: string | undefined,
  today: LocalDate,
): LocalDate | undefined {
  switch (value?.toLowerCase()) {
    case undefined:
    case "сегодня":
      return today;
    case "вчера":
      return LocalDate.addDays(today, -1);
  }
  const [day = "", month = "", year = today.slice(0, 4)] = value?.split(".") ?? [];
  const parsed = LocalDate.schema.safeParse(
    year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0"),
  );
  return parsed.success ? parsed.data : undefined;
}

function clean(s: string): string {
  return s
    .trim()
    .replace(/^[\s«"„]+|[\s»"“.,!]+$/gu, "")
    .trim();
}

/** Parse a single explicit ruble expense when the user gives a leading date or names a payment account. */
export function statedExpenseDetails(
  question: string,
  today: LocalDate,
): ExpenseDetails | undefined {
  const opening = EXPENSE.exec(question);
  if (!opening) return undefined;
  const body = question.slice(opening[0].length).trim();
  const payment = PAYMENT.exec(body);
  const prefix = opening.groups?.["prefix"];
  if (prefix === undefined && payment === null) return undefined;
  if (COMPOUND.test(body)) return { error: "expenseDetails" };

  const purchase = payment === null ? body : body.slice(0, payment.index);
  const amounts = expenseAmounts(purchase);
  const amount = amounts[0];
  const amountMinor = parseMoney(amount?.[1] ?? "", "BYN")?.minor;
  if (
    amounts.length !== 1 ||
    amount?.index === undefined ||
    amountMinor === undefined ||
    amountMinor <= 0
  )
    return { error: "expenseDetails" };

  const account =
    payment === null ? undefined : clean(body.slice(payment.index + payment[0].length));
  if (account === "") return { error: "expenseAccountUnknown" };
  let subject = purchase.slice(0, amount.index) + purchase.slice(amount.index + amount[0].length);
  const dates = [...subject.matchAll(DAY)];
  if (dates.length > 1 || (prefix !== undefined && dates.length > 0))
    return { error: "expenseDateInvalid" };
  const date = parseExpenseDate(prefix ?? dates[0]?.[0], today);
  if (date === undefined) return { error: "expenseDateInvalid" };

  subject = subject
    .replace(DAY, " ")
    .trim()
    .replace(/^(?:в|на|за)\s+/iu, "");
  const merchant = clean(
    subject.replace(/^(?:продуктовом(?:\s+магазине)?|магазине)\s+(?!магазине\s*$)/iu, ""),
  );
  if (merchant === "" || merchant.length > 120 || /\sи\s+\d/iu.test(merchant))
    return { error: "expenseDetails" };
  return { amountMinor, date, merchant, account, cardOnly: /карт/iu.test(payment?.[0] ?? "") };
}

function accountWords(value: string): string[] {
  return [
    ...new Set(
      (
        value
          .toLowerCase()
          .replaceAll("ё", "е")
          .match(/[\p{L}\d]+/gu) ?? []
      ).map((word) => word.replace(/^(зарплат)\p{L}*$/u, "$1").replace(/^(\p{L}{3,})банк$/u, "$1")),
    ),
  ];
}

/** Every word must match a name, bank or mask of the same account. Ambiguity never falls back to cash. */
export function matchExpenseAccount(
  items: readonly AccountListItem[],
  reference: string,
  cardOnly: boolean,
): AccountListItem | undefined {
  const requested = accountWords(reference);
  if (requested.length === 0) return undefined;
  const matches = items.filter((item) => {
    if (item.kind === "unknown-card" || (cardOnly && item.kind !== "card")) return false;
    const words = accountWords([item.name, item.bank, item.mask].join(" "));
    return requested.every((word) => words.includes(word));
  });
  return matches.length === 1 ? matches[0] : undefined;
}
