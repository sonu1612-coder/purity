import { createElement, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { palette } from "@/components/labelens-ui";

export type CapturedWebPhoto = {
  uri: string;
  base64: string;
  mimeType: "image/jpeg";
};

type WebCameraCaptureProps = {
  onCapture: (photo: CapturedWebPhoto) => void;
  onCancel: () => void;
  onError: (message: string) => void;
};

function stopStream(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function formatCameraError(err: unknown): string {
  const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Please allow camera access in your browser, or use Upload photo.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found on this device. You can use Upload photo instead.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your camera is currently in use by another app. Close it and try again, or use Upload photo.";
  }
  return "Could not start the camera. Check browser permissions or use Upload photo.";
}

export function WebCameraCapture({ onCapture, onCancel, onError }: WebCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [starting, setStarting] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      setStarting(true);
      stopStream(streamRef.current);
      streamRef.current = null;

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          onError("Live camera access is unavailable in this browser context. Use Upload photo instead.");
          onCancel();
        }
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode }, width: { ideal: 1600 }, height: { ideal: 1200 } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (cancelled) {
          stopStream(stream);
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setStarting(false);
      } catch (err) {
        if (!cancelled) {
          onError(formatCameraError(err));
          onCancel();
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      stopStream(streamRef.current);
      streamRef.current = null;
    };
  }, [facingMode, onCancel, onError]);

  function handleCapture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      onError("Camera is still warming up. Try capturing again in a moment.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      onError("Could not capture image from camera. Try Upload photo instead.");
      return;
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    const base64 = dataUrl.split(",")[1] ?? "";

    if (!base64) {
      onError("That photo could not be prepared. Please try again.");
      return;
    }
    if (base64.length > 5_500_000) {
      onError("This image is too large to scan. Try moving slightly farther from the label.");
      return;
    }

    stopStream(streamRef.current);
    streamRef.current = null;
    onCapture({ uri: dataUrl, base64, mimeType: "image/jpeg" });
  }

  return (
    <View style={styles.card}>
      <View style={styles.viewport}>
        {createElement("video", {
          ref: videoRef,
          autoPlay: true,
          playsInline: true,
          muted: true,
          style: {
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
            backgroundColor: palette.ink,
          },
        })}

        <View pointerEvents="none" style={styles.frameOverlay}>
          <View style={styles.cornerTL} />
          <View style={styles.cornerTR} />
          <View style={styles.cornerBL} />
          <View style={styles.cornerBR} />
        </View>

        {starting ? (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator color={palette.green} size="large" />
            <Text style={styles.loadingText}>Requesting camera access…</Text>
          </View>
        ) : null}

        <View style={styles.topControls}>
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>CAMERA ON</Text>
          </View>
          <View style={styles.topButtons}>
            <Pressable
              onPress={() => setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))}
              style={({ pressed }) => [styles.iconChip, pressed && { opacity: 0.78 }]}
              accessibilityLabel="Switch camera"
            >
              <Ionicons name="camera-reverse-outline" size={16} color={palette.white} />
              <Text style={styles.chipText}>Flip</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                stopStream(streamRef.current);
                streamRef.current = null;
                onCancel();
              }}
              style={({ pressed }) => [styles.iconChip, pressed && { opacity: 0.78 }]}
              accessibilityLabel="Close camera"
            >
              <Ionicons name="close" size={16} color={palette.white} />
              <Text style={styles.chipText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <View style={styles.footer}>
        <Text style={styles.hint}>Center the ingredients list inside the frame, then capture.</Text>
        <Pressable
          onPress={handleCapture}
          disabled={starting}
          style={({ pressed }) => [
            styles.captureButton,
            starting && { opacity: 0.5 },
            pressed && !starting && { opacity: 0.85 },
          ]}
        >
          <Ionicons name="camera" size={19} color={palette.ink} />
          <Text style={styles.captureButtonText}>Capture label photo</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: palette.white,
    overflow: "hidden",
  },
  viewport: {
    height: 320,
    backgroundColor: palette.ink,
    position: "relative",
    overflow: "hidden",
  },
  frameOverlay: {
    position: "absolute",
    inset: 22,
  },
  cornerTL: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 22,
    height: 22,
    borderLeftWidth: 2.5,
    borderTopWidth: 2.5,
    borderColor: palette.green,
    borderTopLeftRadius: 6,
  },
  cornerTR: {
    position: "absolute",
    right: 0,
    top: 0,
    width: 22,
    height: 22,
    borderRightWidth: 2.5,
    borderTopWidth: 2.5,
    borderColor: palette.green,
    borderTopRightRadius: 6,
  },
  cornerBL: {
    position: "absolute",
    left: 0,
    bottom: 0,
    width: 22,
    height: 22,
    borderLeftWidth: 2.5,
    borderBottomWidth: 2.5,
    borderColor: palette.green,
    borderBottomLeftRadius: 6,
  },
  cornerBR: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 22,
    height: 22,
    borderRightWidth: 2.5,
    borderBottomWidth: 2.5,
    borderColor: palette.green,
    borderBottomRightRadius: 6,
  },
  loadingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(23, 60, 51, 0.85)",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    color: palette.white,
    fontSize: 13,
    fontWeight: "700",
  },
  topControls: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(20, 35, 31, 0.78)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: palette.green,
  },
  liveText: {
    color: palette.white,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  topButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(20, 35, 31, 0.78)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  chipText: {
    color: palette.white,
    fontSize: 11,
    fontWeight: "700",
  },
  footer: {
    padding: 16,
    gap: 12,
    backgroundColor: palette.white,
  },
  hint: {
    color: palette.muted,
    fontSize: 12,
    textAlign: "center",
  },
  captureButton: {
    minHeight: 48,
    borderRadius: 15,
    backgroundColor: palette.green,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  captureButtonText: {
    color: palette.ink,
    fontSize: 14,
    fontWeight: "800",
  },
});
