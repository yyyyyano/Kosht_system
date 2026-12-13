// Сообщение пользователя и результат ассистента. Пока результата нет, показывается один текущий статус.
import { resources } from "@kosht/i18n";
import { Button, VisuallyHidden } from "@mantine/core";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { Info, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { DATA_CARDS, isDataCard, TOOL_CARDS } from "./cards/registry.tsx";
import { Unavailable } from "./cards/Unavailable.tsx";
import { Markdown } from "./Markdown.tsx";
import classes from "./MessageView.module.css";
import { metadataOf } from "./model/messages.ts";
import { StatusBadge } from "../../ui/index.ts";

const toolLabels = resources.ru.tools;
type ToolKey = keyof typeof toolLabels;

/** Подпись шага по имени инструмента; инструмента нет в словаре — запасная (`tools:fallback`). */
function toolKey(name: string): ToolKey {
  return Object.hasOwn(toolLabels, name) ? (name as ToolKey) : "fallback";
}

export function textOf(message: UIMessage): string {
  return message.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
}

export interface MessageViewProps {
  readonly message: UIMessage;
  readonly pending?: boolean;
  /** «Спросить заново» под ответом, где статья изменилась (CHAT-10): вопрос возвращается в поле ввода. */
  readonly onReask?: (() => void) | undefined;
}

export function MessageView({ message, onReask, pending = false }: MessageViewProps) {
  const { t } = useTranslation(["assistant", "tools"]);
  if (message.role === "user") {
    // Сообщение из одних вложений текста не имеет: пузырь не пустой, диктор слышит, что было отправлено.
    const text = textOf(message);
    return (
      <div className={classes.user}>
        <VisuallyHidden>{t("you")}</VisuallyHidden>
        <p className={classes.bubble}>{text === "" ? t("attach.only") : text}</p>
      </div>
    );
  }
  const meta = metadataOf(message);
  const streaming = pending || meta.status === "streaming";
  const interrupted = meta.status === "interrupted";
  const unavailable = meta.answeredBy?.unavailable ?? [];
  const changed = (meta.changedVersionIds ?? []).length > 0;
  const results = message.parts.map((part) => renderResult(part, message.id));
  const hasResult = results.some((result) => result !== null);
  const recentTool = message.parts.findLast(isToolUIPart);
  const waitingText =
    recentTool === undefined ? t("preparing") : t(`tools:${toolKey(getToolName(recentTool))}`);
  const failed = message.parts.some(
    (part) =>
      isToolUIPart(part) &&
      (part.state === "output-error" ||
        part.state === "output-denied" ||
        (part.state === "output-available" && isFailure(part.output))),
  );
  const showFailure = !streaming && !interrupted && failed && textOf(message).trim() === "";
  const clarification = message.parts.findLast(
    (part) => isToolUIPart(part) && getToolName(part) === "ask_user",
  );
  const question = (clarification as { input?: { question?: unknown } } | undefined)?.input
    ?.question;

  return (
    <article className={classes.answer} aria-label={t("bot")}>
      <span className={classes.avatar}>
        <Sparkles size={18} strokeWidth={1.8} aria-hidden />
      </span>
      <div className={classes.parts}>
        {changed && (
          <div className={classes.changed}>
            <StatusBadge tone="warn" icon={TriangleAlert}>
              {t("law.changed")}
            </StatusBadge>
            <span className={classes.muted}>{t("law.changedHint")}</span>
            {onReask !== undefined && (
              <Button variant="default" size="xs" onClick={onReask}>
                {t("law.reask")}
              </Button>
            )}
          </div>
        )}
        {results.map((result, index) => (
          <Fragment key={message.id + "-" + String(index)}>{result}</Fragment>
        ))}
        {!hasResult && streaming && (
          <p className={classes.muted}>
            <Loader2 className={classes.spin} size={16} strokeWidth={1.8} aria-hidden />
            {waitingText}
          </p>
        )}
        {!hasResult &&
          !streaming &&
          !interrupted &&
          !showFailure &&
          (typeof question === "string" && question.trim() !== "" ? (
            <Markdown>{question}</Markdown>
          ) : (
            <p className={classes.muted}>{t("emptyResponse")}</p>
          ))}
        {showFailure && <p className={classes.muted}>{t("toolFailed")}</p>}
        {interrupted && <p className={classes.muted}>{t("interrupted")}</p>}
        {meta.answeredBy !== undefined && unavailable.length > 0 && (
          <p className={classes.muted}>
            <Info size={16} strokeWidth={1.8} aria-hidden />
            {t("answeredBy", {
              count: unavailable.length,
              unavailable: unavailable.join(", "),
              model: meta.answeredBy.model,
            })}
          </p>
        )}
      </div>
    </article>
  );
}

/** Текст и карточки остаются в истории. Состояния инструмента нужны только для текущего статуса. */
function renderResult(part: UIMessage["parts"][number], messageId: string) {
  if (part.type === "text")
    return part.text.trim() === "" ? null : <Markdown>{part.text}</Markdown>;
  if (part.type.startsWith("data-")) {
    if (!isDataCard(part.type)) return <Unavailable />;
    const Card = DATA_CARDS[part.type];
    return <Card data={"data" in part ? part.data : undefined} />;
  }
  if (!isToolUIPart(part) || part.state !== "output-available" || isFailure(part.output))
    return null;
  const Card = TOOL_CARDS[getToolName(part)];
  return Card === undefined ? null : <Card output={part.output} messageId={messageId} />;
}

function isFailure(output: unknown): boolean {
  return typeof output === "object" && output !== null && "ok" in output && output.ok === false;
}
