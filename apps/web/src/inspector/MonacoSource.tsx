import Editor, { loader, type OnMount } from "@monaco-editor/react";
// The core editor plus Python highlighting only, not every bundled language service.
import * as monaco from "monaco-editor/esm/vs/editor/editor.api";
import "monaco-editor/esm/vs/basic-languages/python/python.contribution";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import { useEffect, useRef } from "react";

// Bundle Monaco with the app instead of fetching it from a CDN: TraceCanvas is local-first.
self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

export interface MonacoSourceProps {
  path: string;
  content: string;
  /** 1-based inclusive line range to highlight and reveal. */
  startLine: number;
  endLine: number;
  /** A single line to mark, such as where an exception was raised. */
  markLine?: number;
}

/** Read-only, syntax-highlighted source with the symbol's lines highlighted. */
export default function MonacoSource({ path, content, startLine, endLine, markLine }: MonacoSourceProps) {
  const editorRef = useRef<Parameters<OnMount>[0]>(undefined);
  const decorations = useRef<monaco.editor.IEditorDecorationsCollection>(undefined);

  function highlight() {
    const editor = editorRef.current;
    if (!editor) return;
    const ranges: monaco.editor.IModelDeltaDecoration[] = [{
      range: new monaco.Range(startLine, 1, endLine, 1),
      options: { isWholeLine: true, className: "tracecanvas-symbol-range", linesDecorationsClassName: "tracecanvas-symbol-gutter" },
    }];
    if (markLine) ranges.push({ range: new monaco.Range(markLine, 1, markLine, 1), options: { isWholeLine: true, className: "tracecanvas-mark-line" } });
    decorations.current?.clear();
    decorations.current = editor.createDecorationsCollection(ranges);
    editor.revealLinesInCenterIfOutsideViewport(startLine, Math.min(endLine, startLine + 20));
  }

  useEffect(highlight);

  return <Editor height="100%" theme="vs-dark" language="python" path={path} value={content}
    onMount={editor => { editorRef.current = editor; highlight(); }}
    options={{ readOnly: true, domReadOnly: true, minimap: { enabled: false }, scrollBeyondLastLine: false, fontSize: 12, lineNumbersMinChars: 3, folding: false, wordWrap: "off", automaticLayout: true }} />;
}
