import { TokenView } from "@/components/TokenView";

export default async function TokenPage({
  params,
  searchParams,
}: {
  params: Promise<{ mint: string }>;
  searchParams: Promise<{ run?: string }>;
}) {
  const { mint } = await params;
  const { run } = await searchParams;
  return <TokenView mint={mint} autoRun={run === "1"} />;
}
