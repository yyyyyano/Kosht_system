import { randomUUID } from "node:crypto";
import {
  AccountList,
  AccountListItem,
  AffordResult,
  BudgetLimit,
  BudgetsOverview,
  ChartData,
  DeductionResult,
  SystemCategoryCode,
  Transaction,
} from "@kosht/contract";
import { createT, formatDate, formatMoney, parseMoney, type AgentT } from "@kosht/i18n";
import { LocalDate, Money } from "@kosht/kernel";
import type { UIMessage, UIMessageChunk } from "ai";
import { z } from "zod";
import type { BoundTool } from "../../../platform/tools/bind-tools.ts";
import { matchExpenseAccount, statedExpenseDetails } from "./expense-details.ts";
import {
  formatTransactionList,
  previousMonthDates,
  transactionListRequest,
} from "./transaction-list.ts";

const Amount = String.raw`([0-9]+(?:[ \u00a0\u202f][0-9]{3})*(?:[.,][0-9]{1,2})?)\s*(?:BYN|руб(?:ль|ля|лей|\.?))`;
const SUM = new RegExp(
  String.raw`^посчитай(?:те)?[,\s]+(?:сколько будет\s+)?${Amount}\s*(?:плюс|\+)\s*${Amount}[.!?]?$`,
  "iu",
);
const SET_LIMIT = String.raw`(?:(?:давай(?:те)?\s+)?(?:добавим|установим|поставим)|установи(?:те)?|поставь(?:те)?|добавь(?:те)?)\s+(?:месячный\s+|ежемесячный\s+)?лимит`;
const MONTHLY = String.raw`(?:ежемесячно|в\s+месяц|за\s+месяц)`;
const LIMIT_AMOUNT_FIRST = new RegExp(
  String.raw`^${SET_LIMIT}\s+(?:на\s+)?${Amount}(?:\s+${MONTHLY})?(?:\s+(?:в|на|для)\s+(.+?))?[.!]?$`,
  "iu",
);
const LIMIT_CATEGORY_FIRST = new RegExp(
  String.raw`^${SET_LIMIT}\s+(?:на|для|в)\s+(.+?)\s+${Amount}(?:\s+${MONTHLY})?[.!]?$`,
  "iu",
);
const LIMIT_CHANGE = new RegExp(
  String.raw`^(?<verb>повысь(?:те)?|увеличь(?:те)?|подними(?:те)?|измени(?:те)?)\s+(?:(?:месячный|ежемесячный)\s+)?лимит(?:\s+(?:на|для)\s+(?<category>.+?))?\s+до\s+${Amount}(?:\s+(?:на|для)\s+(?<suffix>.+?))?[.!]?\s*$`,
  "iu",
);
const ACCOUNT_CHANGE_END = String.raw`${Amount}\s+(?:в|у|на)\s+(.+?)\s+`;
const FROM_CASH = String.raw`с\s+наличных\s+на\s+(.+?)\s*[.!]?`;
const CHANGE_ACCOUNT = new RegExp(
  String.raw`^(?:а вот\s+)?(?:операци[яю]|расход)\s+${ACCOUNT_CHANGE_END}(?:поменяй|измени)(?:те)?\s+${FROM_CASH}$`,
  "iu",
);
const CHANGE_ACCOUNT_FIRST = new RegExp(
  String.raw`^(?:поменяй|измени)(?:те)?\s+сч[её]т\s+(?:у\s+)?(?:операции|расхода)\s+${ACCOUNT_CHANGE_END}${FROM_CASH}$`,
  "iu",
);
const UPDATE = new RegExp(
  String.raw`^(?:найди(?:те)?\s+расход на\s+(.+?)\s+за (сегодня|вчера) и измени(?:те)? его сумму|измени(?:те)? сумму расхода на\s+(.+?)\s+за (сегодня|вчера))\s+на\s+${Amount}[.!]?$`,
  "iu",
);
const AFFORD = new RegExp("^могу ли (?:я )?купить [^?!.;]+? за " + Amount + "[.!?]?$", "iu");
const EDUCATION = new RegExp(
  String.raw`^рассчитай(?:те)? (?:налоговый )?вычет за обучение[:,]?\s+(?:я\s+)?заплатил[аи]? за себя\s+${Amount}[.!?]?$`,
  "iu",
);
const EDUCATION_SHORT = new RegExp(
  String.raw`^(?:вычет на обучение[:,]?|сколько вернут налога за обучение,\s+(?:я\s+)?заплатил[аи]?)\s+${Amount}[.!?]?$`,
  "iu",
);
const EXPENSE_TOTAL =
  /^сколько\s+(?:(?:я\s+)?потратил[аи]?|трат|расходов)\s+(?:за\s+)?(сегодня|вчера|в этом месяце|этот месяц|в прошлом месяце|прошлый месяц)[.!?]?$/iu;

function expensePeriod(text: string, today: LocalDate) {
  const match = EXPENSE_TOTAL.exec(text);
  switch (match?.[1]?.toLowerCase()) {
    case "сегодня":
      return { from: today, to: today, label: "expensesToday" } as const;
    case "вчера": {
      const day = LocalDate.addDays(today, -1);
      return { from: day, to: day, label: "expensesYesterday" } as const;
    }
    case "в прошлом месяце":
    case "прошлый месяц":
      return { ...previousMonthDates(today), label: "expensesLastMonth" } as const;
    case "в этом месяце":
    case "этот месяц":
      return {
        from: LocalDate.parse(today.slice(0, 7) + "-01"),
        to: today,
        label: "expensesMonthToDate",
      } as const;
    default:
      return undefined;
  }
}

const LAST_MONTH_FOLLOW_UP = /^(?:а\s+)?в прошлом месяце[.!?]?$/iu;

export function isLastMonthFollowUp(question: string): boolean {
  return LAST_MONTH_FOLLOW_UP.test(question.trim());
}

export function lastMonthCommand(previous: string, today: LocalDate): string {
  const text = previous.trim().replace(/^«(.*)»$/u, "$1");
  if (expensePeriod(text, today) !== undefined) return "Сколько я потратил за прошлый месяц?";
  if (transactionListRequest(text, today)?.type === "expense")
    return "Покажи расходы за прошлый месяц";
  return "Покажи операции за прошлый месяц";
}

const CREATE_ACCOUNT = String.raw`(?:(?:давай(?:те)?\s+)?(?:создадим|откроем|добавим)|(?:хочу\s+)?(?:создать|открыть|добавить)|создай(?:те)?|открой(?:те)?|добавь(?:те)?)\s+(?:новый\s+)?`;
const ACCOUNT_INTENT = new RegExp(
  String.raw`^(?:${CREATE_ACCOUNT}|(?:а\s+)?(?:(?:ты|вы)\s+)?(?:мож(?:ешь|ете)(?:\s+ли)?|можно ли)\s+(?:создать|открыть|добавить)\s+)сч[её]т\s*[.!?,]?$`,
  "iu",
);
const DEPOSIT_INTENT = new RegExp(
  String.raw`^${CREATE_ACCOUNT}(?:сч[её]т[-\s]+)?вклад[.!?]?$`,
  "iu",
);
const ACCOUNT_KIND = String.raw`(?:сч[её]т[-\s]+вклад|вклад|карт[ау]|текущий(?:\s+сч[её]т)?|накопительный(?:\s+сч[её]т)?|наличные)`;
const INITIAL_AMOUNT = String.raw`[0-9]+(?:[ \u00a0\u202f][0-9]{3})*(?:[.,][0-9]{1,2})?`;
const SHORT_ACCOUNT_DETAILS = String.raw`(?<kind>${ACCOUNT_KIND})\s+(?:(?:на\s+|с\s+(?:начальным\s+)?остатком\s+)?(?<amount>${INITIAL_AMOUNT})\s*)?(?<currency>[a-z]{3})`;
const CREATE_WITH_DETAILS = new RegExp(
  String.raw`^${CREATE_ACCOUNT}${SHORT_ACCOUNT_DETAILS}[.!]?$`,
  "iu",
);
const ACCOUNT_DETAILS = new RegExp(String.raw`^${SHORT_ACCOUNT_DETAILS}[.!]?$`, "iu");
const ACCOUNT_FIELDS = new RegExp(
  String.raw`^валюта\s*[:=]?\s*(?<currency>[a-z]{3})\s*,?\s*(?:количество|сумма|(?:начальный\s+)?остаток)\s*[:=]?\s*(?<amount>${INITIAL_AMOUNT})\s*,?\s*тип\s+сч[её]та\s*[:=]?\s*(?<kind>${ACCOUNT_KIND})[.!]?$`,
  "iu",
);

export function isAccountCreationQuestion(question: string): boolean {
  const text = question.trim();
  return ACCOUNT_INTENT.test(text) || CREATE_WITH_DETAILS.test(text);
}

export function clarifiedAccountQuestion(question: string, previous: string): string | undefined {
  const text = question.trim();
  const details = (ACCOUNT_FIELDS.exec(text) ?? ACCOUNT_DETAILS.exec(text))?.groups;
  if (details === undefined) return undefined;
  if (
    !ACCOUNT_INTENT.test(previous.trim()) &&
    !(DEPOSIT_INTENT.test(previous.trim()) && accountKind(details["kind"] ?? "") === "deposit")
  )
    return undefined;
  return ["Создай", details["kind"], details["amount"], details["currency"]]
    .filter(Boolean)
    .join(" ");
}

function accountKind(text: string) {
  const name = text.toLowerCase();
  if (name.startsWith("карт")) return "card";
  if (name.startsWith("текущий")) return "current";
  if (name.startsWith("накопительный")) return "savings";
  if (name === "наличные") return "cash";
  return "deposit";
}

const CALENDAR_ENTRY =
  /^(?:(?<reminder>напомни(?:те)?)|(?:добавь|создай)(?:те)?\s+событие)\s+(?:на\s+)?(?<day>сегодня|завтра)\s*[:,—-]?\s+(?<title>[^?!;\r\n]{1,120}?)[.!]?$/iu;
const CALENDAR_HELP =
  /^(?:а\s+)?какие\s+(?:события|напоминания)\s+(?:(?:ты|вы)\s+)?мож(?:ешь|ете)\s+(?:добавить|создать|поставить)[.!?]?$/iu;
const CLOCK_TIME = /(?:^|\s)(?:в\s+)?\d{1,2}:\d{2}(?!\d)/iu;

const EVENT_WITHOUT_TITLE =
  /^(?:добавь|создай)(?:те)?\s+событие\s+(?:на\s+)?(сегодня|завтра)[.!?]?$/iu;

export function clarifiedCalendarQuestion(
  question: string,
  previous: string,
  response: string,
  t: AgentT,
) {
  const day = EVENT_WITHOUT_TITLE.exec(question.trim())?.[1]?.toLowerCase();
  if (day !== undefined && response === t("calendarExactTime")) {
    const entry = CALENDAR_ENTRY.exec(previous.trim())?.groups;
    const title = entry?.["title"]?.match(/^в\s+\d{1,2}:\d{2}\s+(.+)$/iu)?.[1];
    if (entry?.["reminder"] === undefined && entry?.["day"]?.toLowerCase() === day && title)
      return `Добавь событие на ${day} ${title}`;
  }
  const pendingDay = EVENT_WITHOUT_TITLE.exec(previous.trim())?.[1];
  const title = question.trim();
  if (
    pendingDay &&
    response === t("calendarAskTitle") &&
    /^[^?!;\r\n]{1,120}$/u.test(title) &&
    !EVENT_WITHOUT_TITLE.test(title)
  )
    return `Добавь событие на ${pendingDay} ${title}`;
  return undefined;
}

function calendarCommand(question: string) {
  const text = question.trim().replace(/^«(.*)»$/u, "$1");
  if (CALENDAR_HELP.test(text)) return { kind: "help" } as const;
  const entry = CALENDAR_ENTRY.exec(text)?.groups;
  if (entry === undefined) return undefined;
  const title = entry["title"]?.trim() ?? "";
  if (title === "") return { kind: "help" } as const;
  if (CLOCK_TIME.test(title)) return { kind: "exactTime" } as const;
  return {
    kind: entry["reminder"] === undefined ? "event" : "reminder",
    tomorrow: entry["day"]?.toLowerCase() === "завтра",
    title,
  } as const;
}

const normalize = (value: string) => value.trim().toLocaleLowerCase("ru").replaceAll("ё", "е");

const labels = createT();
const categories = new Map(
  SystemCategoryCode.options.map((code) => [normalize(labels(`categories:system.${code}`)), code]),
);
const CAFE_NAMES = new Set(["кафе", "ресторан", "рестораны", "кафе рестораны", "кафе и рестораны"]);

function limitRequest(question: string) {
  const amountFirst = LIMIT_AMOUNT_FIRST.exec(question);
  if (amountFirst !== null) return { amount: amountFirst[1] ?? "", category: amountFirst[2] ?? "" };
  const categoryFirst = LIMIT_CATEGORY_FIRST.exec(question);
  return categoryFirst === null
    ? undefined
    : {
        amount: categoryFirst[2] ?? "",
        category: categoryFirst[1] ?? "",
      };
}

function resolveLimitCategory(category: string) {
  const name = normalize(category).replace(/^(?:категори[ияю]\s*[:—-]?\s*)/u, "");
  const plain = name.replaceAll(",", " ").replace(/\s+/gu, " ").trim();
  return CAFE_NAMES.has(plain) ? ("cafes" as const) : categories.get(name);
}

function limitChangeRequest(question: string) {
  const match = LIMIT_CHANGE.exec(question);
  if (!match?.groups) return undefined;
  const { verb = "", category, suffix } = match.groups;
  const [, , , amount = ""] = match;
  return { verb, category: category ?? suffix, amount };
}

/** Only a successful tool result in the current sequence of limit requests can name the previous limit. */
export function recentLimitCategory(messages: readonly UIMessage[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "assistant") {
      for (const part of message.parts.toReversed()) {
        if (part.type !== "tool-set_limit" || !("output" in part)) continue;
        const saved = BudgetLimit.safeParse((part.output as { limit?: unknown } | null)?.limit);
        if (saved.success) return saved.data.categoryKey;
      }
    }
    if (message?.role === "user") {
      const text = message.parts
        .map((part) => (part.type === "text" ? part.text : ""))
        .join(" ")
        .trim();
      if (!limitRequest(text) && !limitChangeRequest(text) && !/^категория\s/iu.test(text)) break;
    }
  }
  return undefined;
}

/** Apply a short category reply only to our immediately preceding limit clarification. */
export function clarifiedLimitQuestion(
  question: string,
  previous: string,
  response: string,
  t: AgentT,
) {
  if (response !== t("limitClarifyCategory") && response !== t("limitChangeClarifyCategory"))
    return undefined;
  const category = /^категория\s*[:—-]?\s+(.+?)\s*[.!]?$/iu.exec(question)?.[1];
  if (category === undefined || resolveLimitCategory(category) === undefined) return undefined;
  if (response === t("limitChangeClarifyCategory")) {
    const request = limitChangeRequest(previous.trim());
    return request === undefined
      ? undefined
      : request.verb + " лимит на " + category + " до " + request.amount + " BYN";
  }
  const request = limitRequest(previous.trim());
  return request === undefined
    ? undefined
    : "Установи месячный лимит на " + category + " " + request.amount + " BYN";
}

const ExpenseTotals = z.object({
  expense: Money.schema,
  missingRates: z.number(),
  groups: z.array(
    z.object({ key: z.string(), label: z.string().nullish(), expense: Money.schema }),
  ),
});
const SearchResult = z.object({ items: z.array(Transaction), total: z.number() });

const matchesMerchant = (transaction: Transaction, merchant: string): boolean =>
  [transaction.merchantName, transaction.description].some(
    (value) => value !== null && normalize(value) === merchant,
  );

/** Words from "в Евроопте" also match the saved name "продуктовый Евроопт". */
function matchesMerchantMention(transaction: Transaction, merchant: string): boolean {
  const tokens = (value: string): string[] => normalize(value).match(/[\p{L}\d]+/gu) ?? [];
  const mention = tokens(merchant);
  return (
    mention.length > 0 &&
    [transaction.merchantName, transaction.description].some((value) => {
      const words = tokens(value ?? "");
      return mention.every(
        (word) =>
          words.includes(word) ||
          (word.length >= 5 && word.endsWith("е") && words.includes(word.slice(0, -1))),
      );
    })
  );
}

interface LocalCommandResult {
  readonly text: string;
}

/** Run direct commands through the same scoped tools used by the assistant. */
export async function runLocalCommand(
  question: string,
  today: LocalDate,
  tools: readonly BoundTool[],
  t: AgentT,
  signal: AbortSignal,
  emit: (part: UIMessageChunk) => void,
  previousLimitCategory?: string,
): Promise<LocalCommandResult | undefined> {
  const matchText = question.trim().replace(/^«(.*)»$/u, "$1");
  const done = (text: string): LocalCommandResult => ({ text });
  async function call(name: string, input: unknown, show = true): Promise<unknown> {
    signal.throwIfAborted();
    const tool = tools.find((entry) => entry.name === name);
    if (tool === undefined) return undefined;
    if (!show) return tool.execute(input);
    const toolCallId = randomUUID();
    emit({ type: "tool-input-available", toolCallId, toolName: name, input });
    const output = await tool.execute(input);
    emit({ type: "tool-output-available", toolCallId, output });
    return output;
  }

  const list = transactionListRequest(matchText, today);
  if (list !== undefined) {
    if (list.dates.length === 0) return done(t("transactionListInvalidDates"));
    const rows: Transaction[] = [];
    let total = 0;
    for (const dates of list.dates) {
      const result = SearchResult.safeParse(
        await call("search_transactions", {
          ...dates,
          ...(list.type === undefined ? {} : { type: list.type }),
          limit: list.limit,
        }),
      );
      if (!result.success) return done(t("commandFailed"));
      rows.push(...result.data.items);
      total += result.data.total;
    }
    const accounts =
      rows.length > 0
        ? (AccountList.safeParse(await call("list_accounts", {}, false)).data?.items ?? [])
        : [];
    return done(formatTransactionList(rows.slice(0, list.limit), total, accounts, t));
  }

  const accountDetails = CREATE_WITH_DETAILS.exec(matchText)?.groups;
  if (accountDetails !== undefined) {
    const kind = accountKind(accountDetails["kind"] ?? "");
    const currency = accountDetails["currency"]?.toUpperCase() ?? "";
    const amount = accountDetails["amount"];
    const initialBalance = amount === undefined ? null : parseMoney(amount, currency);
    if (initialBalance === undefined) return done(t("accountDetails"));
    const result = z
      .object({ account: AccountListItem })
      .safeParse(await call("create_account", { account: { kind, currency, initialBalance } }));
    if (!result.success) return done(t("accountCreateFailed"));
    const saved = result.data.account;
    return done(
      kind === "deposit"
        ? t("depositCreated", { amount: formatMoney(saved.initialBalance) })
        : t("accountCreated", {
            kind: labels(`accounts:kind.${saved.kind}`),
            amount: formatMoney(saved.initialBalance),
          }),
    );
  }
  if (DEPOSIT_INTENT.test(matchText)) return done(t("depositDetails"));
  if (
    ACCOUNT_INTENT.test(matchText) ||
    ACCOUNT_FIELDS.test(matchText) ||
    ACCOUNT_DETAILS.test(matchText)
  )
    return done(t("accountDetails"));

  const expenseDetails = statedExpenseDetails(matchText, today);
  if (expenseDetails !== undefined) {
    if ("error" in expenseDetails) return done(t(expenseDetails.error));
    let account;
    if (expenseDetails.account !== undefined) {
      const accounts = AccountList.safeParse(await call("list_accounts", {}, false));
      if (!accounts.success) return done(t("expenseAccountsUnavailable"));
      account = matchExpenseAccount(
        accounts.data.items,
        expenseDetails.account,
        expenseDetails.cardOnly,
      );
      if (account === undefined) return done(t("expenseAccountUnknown"));
      if (account.balance.currency !== "BYN") return done(t("expenseAccountCurrency"));
    }

    const result = z
      .object({ transaction: Transaction, categoryName: z.string().nullable() })
      .safeParse(
        await call("add_transaction", {
          type: "expense",
          date: expenseDetails.date,
          amountMinor: expenseDetails.amountMinor,
          merchant: expenseDetails.merchant,
          ...(account === undefined ? {} : { accountId: account.id, currency: "BYN" }),
        }),
      );
    if (!result.success) return done(t("expenseNotRecorded"));
    const { transaction, categoryName } = result.data;
    const values = {
      amount: formatMoney(transaction.amount),
      date: formatDate(transaction.occurredOn),
    };
    const saved =
      account === undefined
        ? t("expenseRecorded", values)
        : t("expenseRecordedOnAccount", {
            ...values,
            account: account.name ?? account.bank ?? expenseDetails.account ?? "",
          });
    return done(
      saved + (categoryName ? " " + t("expenseRecordedCategory", { category: categoryName }) : ""),
    );
  }

  if (
    /^расскажи(?:те)? (?:про|о) закон(?:е)?(?: республики беларусь)? [«"]?о защите прав потребителей[»"]?[.!?]?$/iu.test(
      matchText,
    )
  ) {
    const actId = "H10200090";
    const parsed = z
      .object({ act: z.object({ actId: z.literal(actId), title: z.string() }) })
      .safeParse(await call("law_act_card", { actId }));
    if (!parsed.success) return done(t("lawCardMissing"));
    return done(
      t("lawCardFound", {
        title: parsed.data.act.title,
        url: "https://pravo.by/document/?guid=3871&p0=" + actId,
      }),
    );
  }

  const sum = SUM.exec(matchText);
  if (sum) {
    const first = parseMoney(sum[1] ?? "", "BYN");
    const second = parseMoney(sum[2] ?? "", "BYN");
    if (!first || !second) return done(t("commandFailed"));
    const output = await call("calculator", {
      op: "sum",
      values: [first.minor, second.minor],
      currency: "BYN",
    });
    const parsed = z.object({ text: z.string() }).safeParse(output);
    return done(
      parsed.success ? t("sumCalculated", { amount: parsed.data.text }) : t("commandFailed"),
    );
  }

  const moveAccount = CHANGE_ACCOUNT.exec(matchText) ?? CHANGE_ACCOUNT_FIRST.exec(matchText);
  if (moveAccount !== null) {
    const amount = parseMoney(moveAccount[1] ?? "", "BYN");
    const merchant = moveAccount[2]?.trim() ?? "";
    if (!amount || amount.minor <= 0 || merchant === "") return done(t("expenseIdentify"));

    const accounts = AccountList.safeParse(await call("list_accounts", {}, false));
    if (!accounts.success) return done(t("commandFailed"));
    const cash = accounts.data.items.filter(
      (account) => account.kind === "cash" && account.balance.currency === "BYN",
    );
    const result = SearchResult.safeParse(
      await call("search_transactions", {
        type: "expense",
        minAmount: amount.minor,
        maxAmount: amount.minor,
        limit: 50,
      }),
    );
    if (!result.success) return done(t("commandFailed"));
    const matches = result.data.items.filter(
      (item) =>
        item.amount.currency === "BYN" &&
        item.amount.minor === amount.minor &&
        cash.some((account) => account.id === item.accountId) &&
        matchesMerchantMention(item, merchant),
    );
    const [transaction] = matches;
    if (
      transaction === undefined ||
      matches.length !== 1 ||
      result.data.total > result.data.items.length
    )
      return done(t("transactionAccountIdentify"));

    const target = moveAccount[3]?.trim() ?? "";
    const card = /^карт[ау](?:\s+|$)/iu.exec(target);
    const cards = accounts.data.items.filter(
      (account) => account.kind === "card" && account.balance.currency === "BYN",
    );
    const reference = target.slice(card?.[0].length ?? 0).trim();
    const account =
      card && reference === "" && cards.length === 1
        ? cards[0]
        : matchExpenseAccount(accounts.data.items, reference, card !== null);
    if (account === undefined) return done(t("transactionAccountClarify"));
    if (
      account.id === transaction.accountId ||
      account.balance.currency !== transaction.amount.currency
    )
      return done(t("transactionAccountInvalid"));

    const changed = z.object({ transaction: Transaction }).safeParse(
      await call("update_transaction", {
        id: transaction.id,
        accountId: account.id,
        expectedVersion: transaction.version,
      }),
    );
    if (!changed.success || changed.data.transaction.accountId !== account.id)
      return done(t("transactionAccountNotChanged"));
    return done(
      t("transactionAccountChanged", {
        amount: formatMoney(changed.data.transaction.amount),
        merchant: changed.data.transaction.merchantName ?? merchant,
        account: account.name ?? account.bank ?? (reference || t("transactionAccountCard")),
      }),
    );
  }

  const update = UPDATE.exec(matchText);
  if (update) {
    const merchant = normalize(update[1] ?? update[3] ?? "");
    const amount = parseMoney(update[5] ?? "", "BYN");
    if (!amount || amount.minor <= 0 || merchant === "" || merchant.length > 100)
      return done(t("commandFailed"));
    const date =
      normalize(update[2] ?? update[4] ?? "") === "вчера" ? LocalDate.addDays(today, -1) : today;
    const found = SearchResult.safeParse(
      await call("search_transactions", {
        query: merchant,
        from: date,
        to: date,
        type: "expense",
        limit: 50,
      }),
    );
    if (!found.success) return done(t("commandFailed"));
    const matches = found.data.items.filter((transaction) =>
      matchesMerchant(transaction, merchant),
    );
    const [transaction] = matches;
    if (
      transaction === undefined ||
      matches.length !== 1 ||
      found.data.total > found.data.items.length
    )
      return done(t("expenseIdentify"));
    if (transaction.amount.currency !== "BYN") return done(t("commandFailed"));
    const changed = z
      .object({ transaction: Transaction })
      .safeParse(
        await call("update_transaction", { id: transaction.id, amountMinor: amount.minor }),
      );
    return done(
      changed.success && changed.data.transaction.amount.minor === amount.minor
        ? t("expenseChanged", { amount: formatMoney(changed.data.transaction.amount) })
        : t("commandFailed"),
    );
  }

  const remove =
    /^(?:удали(?:те)?)\s+(?:(все траты|все расходы) за (сегодня|вчера)|(?:сегодняшний расход на (.+?)|расход на (.+?) за (сегодня|вчера)))[.!]?$/iu.exec(
      matchText,
    );
  if (remove) {
    const merchant = normalize(remove[3] ?? remove[4] ?? "");
    const date =
      normalize(remove[2] ?? remove[5] ?? "") === "вчера" ? LocalDate.addDays(today, -1) : today;
    if (merchant.length > 100 || (!remove[1] && !merchant)) return done(t("expenseIdentify"));
    const found = SearchResult.safeParse(
      await call("search_transactions", {
        ...(merchant === "" ? {} : { query: merchant }),
        from: date,
        to: date,
        type: "expense",
        limit: 50,
      }),
    );
    if (!found.success) return done(t("commandFailed"));
    const matches =
      merchant === ""
        ? found.data.items
        : found.data.items.filter((item) => matchesMerchant(item, merchant));
    if (
      matches.length === 0 ||
      (merchant !== "" && matches.length !== 1) ||
      found.data.total > found.data.items.length
    )
      return done(t("expenseIdentify"));
    const result = z
      .object({
        ok: z.literal(true),
        pending: z.object({ decisionId: z.uuid(), count: z.int().positive() }),
      })
      .safeParse(await call("delete_transaction", { ids: matches.map((item) => item.id) }));
    return done(
      result.success
        ? t("expenseConfirmDelete", { count: result.data.pending.count })
        : t("commandFailed"),
    );
  }

  const purchase = AFFORD.exec(matchText);
  if (purchase) {
    const price = parseMoney(purchase[1] ?? "", "BYN");
    if (!price || price.minor <= 0) return done(t("commandFailed"));
    const result = AffordResult.safeParse(await call("afford_scenarios", { price }));
    return done(result.success ? t("purchaseCalculated") : t("commandFailed"));
  }

  const education = EDUCATION.exec(matchText) ?? EDUCATION_SHORT.exec(matchText);
  if (education) {
    const paid = parseMoney(education[1] ?? "", "BYN");
    if (!paid || paid.minor <= 0) return done(t("commandFailed"));
    const result = DeductionResult.safeParse(
      await call("calculate_deduction", { kind: "education", paid }),
    );
    if (!result.success) return done(t("commandFailed"));
    const { savingTotal, ratePercent } = result.data;
    return done(
      savingTotal !== null && ratePercent !== null
        ? t("deductionCalculatedAmount", {
            amount: formatMoney(savingTotal.amount),
            rate: ratePercent,
          })
        : t("deductionCalculated"),
    );
  }

  if (EVENT_WITHOUT_TITLE.test(matchText)) return done(t("calendarAskTitle"));
  const calendar = calendarCommand(matchText);
  if (calendar !== undefined) {
    if (calendar.kind === "help") return done(t("calendarHelp"));
    if (calendar.kind === "exactTime") return done(t("calendarExactTime"));
    const on = calendar.tomorrow ? LocalDate.addDays(today, 1) : today;
    const result = await call("create_event", {
      title: calendar.title,
      on,
      type: "own",
      remindDays: calendar.kind === "reminder" ? [0] : [],
    });
    const parsed = z.object({ event: z.object({ on: LocalDate.schema }) }).safeParse(result);
    return done(
      parsed.success
        ? t(calendar.kind === "reminder" ? "reminderCreated" : "calendarEventCreated", {
            date: formatDate(parsed.data.event.on),
          })
        : t("commandFailed"),
    );
  }

  const limit = limitRequest(matchText);
  const limitChange = limitChangeRequest(matchText);
  if (limit !== undefined || limitChange !== undefined) {
    const amount = parseMoney(limit?.amount ?? limitChange?.amount ?? "", "BYN");
    if (!amount || amount.minor <= 0) return done(t("commandFailed"));
    const categoryText = limit?.category ?? limitChange?.category;
    const category = categoryText === undefined ? undefined : resolveLimitCategory(categoryText);
    let categoryKey = category === undefined ? undefined : "system:" + category;
    if (limitChange !== undefined) {
      if (categoryText !== undefined && category === undefined)
        return done(t("limitChangeClarifyCategory"));
      const overview = BudgetsOverview.safeParse(await call("list_budgets", {}, false));
      if (!overview.success) return done(t("limitNotSet"));
      const limits = overview.data.limits;
      categoryKey ??=
        previousLimitCategory ?? (limits.length === 1 ? limits[0]?.categoryKey : undefined);
      if (categoryKey === undefined)
        return done(t(limits.length === 0 ? "limitMissing" : "limitChangeClarifyCategory"));
      const current = limits.find((item) => item.categoryKey === categoryKey);
      if (current === undefined) return done(t("limitMissing"));
      if (
        !limitChange.verb.toLowerCase().startsWith("измени") &&
        amount.minor <= current.limit.minor
      )
        return done(t("limitIncreaseTooSmall", { amount: formatMoney(current.limit) }));
    } else if (categoryKey === undefined) {
      return done(t("limitClarifyCategory"));
    }

    const result = await call("set_limit", { categoryKey, limit: amount });
    const parsed = z.object({ limit: BudgetLimit }).safeParse(result);
    if (
      !parsed.success ||
      parsed.data.limit.categoryKey !== categoryKey ||
      parsed.data.limit.limit.minor !== amount.minor
    )
      return done(t("limitNotSet"));
    const saved = parsed.data.limit;
    const systemCategory = SystemCategoryCode.safeParse(saved.categoryKey.split(":")[1]);
    return done(
      t(limitChange === undefined ? "limitSet" : "limitChanged", {
        amount: formatMoney(saved.limit),
        category: systemCategory.success
          ? labels(`categories:system.${systemCategory.data}`)
          : (categoryText ?? t("limitCategoryFallback")),
        remaining: formatMoney(saved.remaining),
      }),
    );
  }

  const chart =
    /^(?:построй(?:те)?|покажи(?:те)?) график (?:моих )?(?:расходов|трат) за сегодня по категориям[.!?]?$/iu.test(
      matchText,
    );
  const period = chart
    ? ({ from: today, to: today, label: "expensesToday" } as const)
    : expensePeriod(matchText, today);
  if (period === undefined) return undefined;
  const parsed = ExpenseTotals.safeParse(
    await call("aggregate_transactions", {
      from: period.from,
      to: period.to,
      group_by: "category",
    }),
  );
  if (!parsed.success) return done(t("commandFailed"));
  const { expense, groups, missingRates } = parsed.data;
  if (chart) {
    const visible = groups.filter((group) => group.expense.minor !== 0).slice(0, 60);
    if (visible.length === 0) return done(t("chartEmpty"));
    const data = ChartData.parse({
      kind: "bar",
      title: t("chartToday"),
      unit: "money",
      currency: expense.currency,
      labels: visible.map((group) => (group.label ?? group.key).slice(0, 60)),
      series: [{ name: t("chartToday"), values: visible.map((group) => group.expense.minor) }],
    });
    emit({ type: "data-chart", data });
  }
  return done(
    t(period.label, { amount: formatMoney(expense) }) +
      (missingRates > 0 ? "\n\n" + t("expensesMissingRates") : ""),
  );
}
