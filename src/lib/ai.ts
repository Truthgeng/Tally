// One place for AI calls. The free AI Gateway credit only covers some models,
// so Tally tries a short list of cheap models in order and remembers the first
// one the account accepts. Set AI_MODEL to force a specific model.
import { generateText } from "ai";

const CANDIDATES = [
  // Paid tier first, then models Vercel lists for the free monthly credit.
  "anthropic/claude-haiku-5.5",
  "deepseek/deepseek-v4.1-flash-1017",
  "zai/glm-5.4",
  "alibaba/qwen4-35b-a3b",
  "minimax/minimax-m4",
  "inception/mercury-3",
];

let working: string | null = null;

const notAllowed = (m: string) => /free tier|do not have access|not found|no such model|not available|unknown model/i.test(m);

type Args = Omit<Parameters<typeof generateText>[0], "model">;

export async function ask(args: Args): Promise<string> {
  const list = process.env.AI_MODEL ? [process.env.AI_MODEL] : working ? [working, ...CANDIDATES.filter((c) => c !== working)] : CANDIDATES;
  let last: Error | null = null;
  for (const model of list) {
    try {
      const { text } = await generateText({ ...(args as object), model, maxRetries: 1 } as Parameters<typeof generateText>[0]);
      working = model;
      return text.replace(/—/g, ",").trim();
    } catch (e) {
      last = e as Error;
      if (!notAllowed(last.message)) throw last;
    }
  }
  throw last ?? new Error("No AI model available");
}

export const lastWorkingModel = () => working;
