import { ReactFlowProvider } from "@xyflow/react";
import { useEditorModel } from "@/hooks/use-editor-model";
import { renderEditor } from "./EditorView";

function Editor() {
  return renderEditor(useEditorModel());
}

export function AirSketchApp() {
  return (
    <ReactFlowProvider>
      <Editor />
    </ReactFlowProvider>
  );
}
