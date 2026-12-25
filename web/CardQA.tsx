// Questions on a card (server/cardqa.ts; docs/cards.md "Questions on a card"): under an option (or a whole stack card)
// the person's questions and the agent's answers. "?" next to an option points the chat's reply box at it
// (cardtarget.ts); nothing is picked and the card keeps its buttons.
import type { CardQuestion } from "./api.ts";
import { Md } from "./md.tsx";
import { MediaList } from "./Chat.tsx";
import { useT } from "./i18n.ts";

/** The questions of one option (`option` a number), or of the whole card (`option` null: questions without one). */
export const questionsFor = (qa: CardQuestion[] | undefined, option: number | null) => (qa ?? []).filter((q) => (option === null ? q.option === undefined : q.option === option));

/** The questions and answers under an option or a card. */
export function QuestionThread({ qa, option }: { qa?: CardQuestion[]; option: number | null }) {
  const tr = useT();
  const list = questionsFor(qa, option);
  if (!list.length) return null;
  return (
    <div className="card-qa" role="group" aria-label={tr("Questions on this card")}>
      {list.map((q) => (
        <div key={q.id} className="card-qa-item">
          <div className="card-qa-q">
            <span className="card-qa-who">{tr("You")}</span> {q.q}
          </div>
          {q.a ? (
            <div className="card-qa-a">
              <Md text={q.a} />
              {!!q.media?.length && <MediaList paths={q.media} />}
            </div>
          ) : (
            <div className="card-qa-a waiting" role="status">
              <span className="card-qa-dots" aria-hidden /> {tr("The agent answers…")}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

