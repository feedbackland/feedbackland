"use client";

import { useCallback, useRef, useState } from "react";
import ReactCrop, {
  centerCrop,
  makeAspectCrop,
  type PercentCrop,
} from "react-image-crop";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import "react-image-crop/dist/ReactCrop.css";
import { Trash2Icon, UploadIcon } from "lucide-react";
function centerAspectCrop(
  mediaWidth: number,
  mediaHeight: number,
  aspect: number,
): PercentCrop {
  return centerCrop(
    makeAspectCrop(
      {
        unit: "%",
        width: 50,
        height: 50,
      },
      aspect,
      mediaWidth,
      mediaHeight,
    ),
    mediaWidth,
    mediaHeight,
  );
}

function getCroppedImg(image: ImageBitmap, crop: PercentCrop): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Image cropping is unavailable.");
  }

  const scaleX = image.width / 100,
    scaleY = image.height / 100;
  const sourceX = crop.x * scaleX,
    sourceY = crop.y * scaleY;
  const sourceWidth = crop.width * scaleX,
    sourceHeight = crop.height * scaleY;
  const scale = Math.min(1, 2000 / Math.max(sourceWidth, sourceHeight));
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.drawImage(
    image,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Image cropping failed.")),
      "image/png",
    ),
  );
}

export function ImageCropper({
  open,
  file,
  onClose,
  onCrop,
  committing,
}: {
  committing: boolean;
  open: boolean;
  file: File;
  onClose: () => void;
  onCrop: (croppedImage: Blob) => Promise<void>;
}) {
  const aspect = 1;
  const original = useRef<ImageBitmap | null>(null);
  const [crop, setCrop] = useState<PercentCrop>();
  const [error, setError] = useState("");
  const [processing, setProcessing] = useState(false);

  // The preview gets pixels only. Retain the original bitmap for the final
  // crop so scaling the preview or resizing the dialog cannot reduce quality.
  const preview = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return;
      let active = true;
      setCrop(undefined);
      setError("");
      async function draw(target: HTMLCanvasElement) {
        const ctx = target.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        const image = await createImageBitmap(file, {
          imageOrientation: "from-image",
        });
        if (!active) {
          image.close();
          return;
        }
        original.current = image;
        const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
        target.width = Math.max(1, Math.round(image.width * scale));
        target.height = Math.max(1, Math.round(image.height * scale));
        ctx.drawImage(image, 0, 0, target.width, target.height);
        setCrop(centerAspectCrop(image.width, image.height, aspect));
      }
      void draw(canvas).catch(() => {
        if (!active) return;
        original.current?.close();
        original.current = null;
        setError(
          "This browser could not decode the logo. Cancel and choose another image.",
        );
      });
      return () => {
        active = false;
        original.current?.close();
        original.current = null;
      };
    },
    [file],
  );

  async function handleOnCrop() {
    if (!crop?.width || !crop.height || !original.current || processing) return;
    setProcessing(true);
    setError("");
    try {
      await onCrop(await getCroppedImg(original.current, crop));
    } catch {
      setError(
        "The logo could not be cropped. Choose another image and try again.",
      );
    } finally {
      setProcessing(false);
    }
  }

  const handleOnClose = () => {
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) handleOnClose();
      }}
    >
      <DialogContent closeDisabled={committing}>
        <DialogTitle className="sr-only">Upload logo</DialogTitle>
        <div className="mx-auto flex max-w-full items-center justify-center">
          <ReactCrop
            crop={crop}
            onChange={(_, percentCrop) => setCrop(percentCrop)}
            aspect={aspect}
            className="max-w-full"
          >
            <canvas
              ref={preview}
              className="block h-auto max-h-96 max-w-full touch-none rounded-none"
              role="img"
              aria-label="Image Cropper"
            />
          </ReactCrop>
        </div>
        {error && <p role="alert">{error}</p>}
        <DialogFooter className="">
          <DialogClose asChild>
            <Button
              size={"sm"}
              type="button"
              disabled={committing}
              className="w-fit"
              variant={"outline"}
            >
              <Trash2Icon className="mr-1.5 size-4" />
              Cancel
            </Button>
          </DialogClose>
          <Button
            type="submit"
            size={"sm"}
            className="w-fit"
            onClick={handleOnCrop}
            disabled={!crop?.width || !crop.height || processing}
            loading={processing}
          >
            <UploadIcon className="mr-1.5 size-4" />
            Crop and upload
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
