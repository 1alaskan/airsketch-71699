import { createFileRoute } from "@tanstack/react-router";
import { AirSketchApp } from "@/components/airsketch/AirSketchApp";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "AirSketch — Talk a compressed air system into a diagram" },
      { name: "description", content: "Describe a compressed air system by voice or text and watch an editable flow schematic build in real time." },
      { property: "og:title", content: "AirSketch — Voice-built compressed air schematics" },
      { property: "og:description", content: "Describe compressors, dryers, filters and receivers out loud; AirSketch draws the flow diagram live." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AirSketchApp,
});
