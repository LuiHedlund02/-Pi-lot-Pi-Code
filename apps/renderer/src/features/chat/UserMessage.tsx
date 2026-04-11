import { memo } from "react";

interface UserMessageProps {
  text: string;
  images?: string[];
}

export const UserMessage = memo(function UserMessage({ text, images }: UserMessageProps) {
  if (!text.trim() && (!images || images.length === 0)) {
    return null;
  }

  return (
    <div className="mb-4 rounded-lg bg-muted p-4 text-sm leading-6 text-foreground">
      {images && images.length > 0 ? (
        <div className="mb-3 flex flex-wrap gap-2">
          {images.map((image, index) => (
            <img
              key={`${image}-${index}`}
              src={image}
              alt={`Attachment ${index + 1}`}
              className="max-h-48 rounded-md border border-border object-cover"
              loading="lazy"
            />
          ))}
        </div>
      ) : null}
      {text ? <p className="whitespace-pre-wrap">{text}</p> : null}
    </div>
  );
});
