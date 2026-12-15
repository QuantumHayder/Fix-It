// A unified diff with colours: "+" added, "-" removed, "@@" position header.
export default function DiffLines({ diff }: { diff: string }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-hero/10 bg-white py-2 text-xs leading-relaxed">
      {diff.split("\n").map((line, i) => (
        <div key={i} className={"px-4 " + lineStyle(line)}>{line || " "}</div>
      ))}
    </pre>
  );
}

function lineStyle(line: string) {
  if (line.startsWith("+++") || line.startsWith("---")) return "text-hero-muted";
  if (line.startsWith("@@")) return "bg-hero/5 text-hero-blue";
  if (line.startsWith("+")) return "bg-green-50 text-green-800";
  if (line.startsWith("-")) return "bg-red-50 text-red-800";
  return "text-hero";
}
