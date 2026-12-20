import React from "react";
import { common, createLowlight } from "lowlight";
const lowlight = createLowlight(common);
type Leaf = ReturnType<typeof lowlight.highlight>["children"][number];
function render(item: Leaf, index: number): React.ReactNode {
  if (item.type === "text") return item.value;
  if (item.type !== "element") return null;
  return (
    <span
      key={index}
      className={String(item.properties.className || "").replaceAll(",", " ")}
    >
      {item.children.map(render)}
    </span>
  );
}
export default function Highlight({
  lang,
  text,
}: {
  lang: string;
  text: string;
}) {
  try {
    return lowlight.registered(lang)
      ? lowlight.highlight(lang, text).children.map(render)
      : text;
  } catch {
    return text;
  }
}
