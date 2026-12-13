import type { AccountListItem, Transaction } from "@kosht/contract";
import { createT, formatDate, formatMoney, type AgentT } from "@kosht/i18n";
import { LocalDate } from "@kosht/kernel";
import { parseExpenseDate } from "./expense-details.ts";

type Dates = { readonly from?: LocalDate; readonly to?: LocalDate };

const LABELS = createT();
const LIST =
  /^(?:покажи(?:те)?|показать|перечисли(?:те)?|выведи(?:те)?|список)\s+(?:мне\s+)?(?:(?:все|всех|мои|моих|последние|последних)\s+)*(?<kind>операции|операций|расходы|расходов|траты|трат)(?:\s+(?<period>.+?))?[.!?]?$/iu;
const DAY = String.raw`(?:\d{1,2}\.\d{1,2}(?:\.\d{4})?|сегодня|вчера)`;
const RANGE = new RegExp(String.raw`^с\s+(${DAY})\s+по\s+(${DAY})$`, "iu");
const SELECTED = new RegExp(
  String.raw`^(?:(?:за|по(?:\s+датам)?|на)\s+)?(${DAY})(?:\s*(?:,|\sи)\s*(${DAY}))?$`,
  "iu",
);

const LAST_MONTH = /^(?:за\s+прошлый месяц|в прошлом месяце)$/iu;

export function previousMonthDates(today: LocalDate) {
  const currentStart = LocalDate.parse(today.slice(0, 7) + "-01");
  const to = LocalDate.addDays(currentStart, -1);
  return { from: LocalDate.parse(to.slice(0, 7) + "-01"), to };
}

export function transactionListRequest(question: string, today: LocalDate) {
  const match = LIST.exec(question);
  if (!match?.groups) return undefined;
  const kind = match.groups["kind"]?.toLowerCase();
  const type = kind?.startsWith("операци") ? undefined : ("expense" as const);
  const period = match.groups["period"];
  if (period === undefined) return { dates: [{} as Dates], type, limit: 20 };

  if (LAST_MONTH.test(period)) return { dates: [previousMonthDates(today)], type, limit: 50 };

  const range = RANGE.exec(period);
  const selected = range ?? SELECTED.exec(period);
  if (selected === null) return undefined;
  const first = parseExpenseDate(selected[1], today);
  const second = selected[2] === undefined ? first : parseExpenseDate(selected[2], today);
  if (first === undefined || second === undefined || (range !== null && first > second))
    return { dates: [], type, limit: 50 };

  const from = first < second ? first : second;
  const to = first < second ? second : first;
  const dates: Dates[] =
    range !== null || LocalDate.daysBetween(from, to) <= 1
      ? [{ from, to }]
      : [
          { from: to, to },
          { from, to: from },
        ];
  return { dates, type, limit: 50 };
}

function markdownText(value: string): string {
  return value
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[\\`*_{}[\]()<>~]/gu, "\\$&");
}

function accountLabel(account: AccountListItem): string {
  if (account.name !== null) return account.name;
  if (account.bank !== null && account.mask !== null)
    return LABELS("accounts:maskName", { bank: account.bank, mask: account.mask });
  return LABELS(`accounts:kind.${account.kind}`);
}

export function formatTransactionList(
  rows: readonly Transaction[],
  total: number,
  accounts: readonly AccountListItem[],
  t: AgentT,
): string {
  if (rows.length === 0) return t("transactionListEmpty");
  const names = new Map(accounts.map((account) => [account.id, accountLabel(account)]));
  const groups = new Map<LocalDate, string[]>();
  for (const row of rows) {
    const title = row.merchantName?.trim() || row.description.trim() || t("transactionListUnnamed");
    const account = names.get(row.accountId) ?? t("transactionListUnknownAccount");
    const sign = row.direction === "out" ? "−" : "+";
    const line =
      "- " +
      markdownText(title) +
      " — " +
      sign +
      formatMoney(row.amount) +
      " · " +
      markdownText(account);
    const group = groups.get(row.occurredOn);
    if (group === undefined) groups.set(row.occurredOn, [line]);
    else group.push(line);
  }
  const lines = [...groups].map(
    ([day, items]) => "**" + formatDate(day) + "**\n\n" + items.join("\n"),
  );
  if (rows.length < total) lines.push(t("transactionListPartial", { shown: rows.length, total }));
  return lines.join("\n\n");
}
