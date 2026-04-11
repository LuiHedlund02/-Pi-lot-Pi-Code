import { usePreviewStore } from "../../stores/preview-store";
import { AnnotationPin } from "./AnnotationPin";

export function AnnotationOverlay() {
  const annotations = usePreviewStore((state) => state.annotations);
  const hoveredElement = usePreviewStore((state) => state.hoveredElement);
  const inspectMode = usePreviewStore((state) => state.inspectMode);
  const updateAnnotationComment = usePreviewStore((state) => state.updateAnnotationComment);
  const removeAnnotation = usePreviewStore((state) => state.removeAnnotation);

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      {inspectMode && hoveredElement ? (
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-blue-500 bg-blue-500/10"
          style={{
            left: hoveredElement.boundingRect.x,
            top: hoveredElement.boundingRect.y,
            width: hoveredElement.boundingRect.width,
            height: hoveredElement.boundingRect.height,
          }}
        />
      ) : null}

      {annotations.map((annotation, index) => (
        <div
          className="absolute"
          key={annotation.id}
          style={{
            left: annotation.element.boundingRect.x,
            top: annotation.element.boundingRect.y,
            transform: "translate(-50%, -50%)",
          }}
        >
          <AnnotationPin
            annotation={annotation}
            index={index}
            onRemove={removeAnnotation}
            onUpdateComment={updateAnnotationComment}
          />
        </div>
      ))}
    </div>
  );
}
