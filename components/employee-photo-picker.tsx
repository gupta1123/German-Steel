'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2, Upload } from 'lucide-react';
import { validateEmployeePhoto } from '@/lib/employee-photo-api';
import { Button } from '@/components/ui/button';

export function EmployeePhotoPicker({
  file,
  onChange,
  disabled,
  onValidatingChange,
  onErrorChange,
  currentUrl,
  onDelete,
  onSave,
}: {
  currentUrl?: string | null;
  onDelete?: () => void;
  onSave?: () => void;
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
  onValidatingChange?: (value: boolean) => void;
  onErrorChange?: (value: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const sequence = useRef(0);
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  const clear = () => {
    sequence.current++;
    setError(null);
    onErrorChange?.(null);
    onChange(null);
    setValidating(false);
    onValidatingChange?.(false);
  };
  const picture = file ? preview : currentUrl;
  const locked = disabled || validating;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 sm:gap-4">
        <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted sm:size-16">
          {picture ? (
            // eslint-disable-next-line @next/next/no-img-element -- private blob URL
            <img
              src={picture}
              alt={file ? 'Selected profile picture' : 'Current profile picture'}
              className="size-full object-cover"
            />
          ) : (
            <Camera className="size-5 text-muted-foreground" />
          )}
        </div>
        <div className="hidden min-w-0 flex-1 sm:block">
          <h2 className="text-sm font-semibold">Profile picture</h2>
          <p className="truncate text-xs text-muted-foreground">{file ? file.name : 'JPEG or PNG, up to 5 MiB'}</p>
        </div>
        <input
          ref={input}
          type="file"
          hidden
          accept="image/jpeg,image/png"
          disabled={locked}
          aria-label="Choose profile picture"
          onChange={async (event) => {
            const selected = event.target.files?.[0];
            event.target.value = '';
            if (!selected) return;
            const current = ++sequence.current;
            onChange(null);
            setError(null);
            onErrorChange?.(null);
            setValidating(true);
            onValidatingChange?.(true);
            try {
              await validateEmployeePhoto(selected);
              if (current === sequence.current) onChange(selected);
            } catch (cause) {
              if (current === sequence.current) {
                const message = cause instanceof Error ? cause.message : 'Choose a valid image.';
                setError(message);
                onErrorChange?.(message);
              }
            } finally {
              if (current === sequence.current) {
                setValidating(false);
                onValidatingChange?.(false);
              }
            }
          }}
        />
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          {file && onSave ? (
            <>
              <Button type="button" size="sm" disabled={locked} onClick={onSave}>
                Save picture
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={locked} onClick={clear}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={locked}
                onClick={() => input.current?.click()}
              >
                {validating ? <Loader2 className="animate-spin" /> : <Upload className="hidden sm:block" />}
                {validating ? 'Checking…' : picture ? 'Replace' : 'Add photo'}
              </Button>
              {file ? (
                <Button type="button" size="sm" variant="ghost" disabled={locked} onClick={clear}>
                  Clear
                </Button>
              ) : (
                currentUrl &&
                onDelete && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    disabled={locked}
                    onClick={onDelete}
                  >
                    <Trash2 className="hidden sm:block" />
                    Delete
                  </Button>
                )
              )}
            </>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
