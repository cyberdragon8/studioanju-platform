import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { getProject } from "@/lib/projects/queries";
import { projectPrefix } from "@/lib/storage";
import { imageUploadTypes, MAX_IMAGE_BYTES } from "@/lib/inspiration/image-type";
import { MAX_LISTING_FILE_BYTES } from "@/lib/listings/tags";
import { uploadMeta } from "@/lib/validation/projects";
import { audioUploadTypes, MAX_AUDIO_BYTES } from "@/lib/validation/site-visits";

// Issues a short lived upload token so the browser can send a file straight to the private store.
// The token is only issued for a path inside a project that belongs to the signed-in user's studio.
export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const ctx = await getContext();
        if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage")) throw new Error("Not allowed");
        // The payload is "projectId" for documents, "projectId|image" for inspiration images and room photos,
        // "projectId|plan" for floor plans, "projectId|listing" for property listing photos and floor plans, or
        // "projectId|audio" for site visit voice notes.
        const [projectId, purpose] = (clientPayload ?? "").split("|");
        if (!/^[0-9a-f-]{36}$/.test(projectId) || !(await getProject(ctx.studio.id, projectId))) throw new Error("Project not found");
        if (!pathname.startsWith(projectPrefix(ctx.studio.id, projectId)) || pathname.includes("..")) throw new Error("Invalid path");
        return {
          allowedContentTypes:
            purpose === "image" ? imageUploadTypes : purpose === "plan" || purpose === "listing" ? ["application/pdf", "image/jpeg", "image/png", "image/webp"] : purpose === "audio" ? audioUploadTypes : Object.keys(uploadMeta.types),
          maximumSizeInBytes: purpose === "image" ? MAX_IMAGE_BYTES : purpose === "audio" ? MAX_AUDIO_BYTES : purpose === "listing" ? MAX_LISTING_FILE_BYTES : uploadMeta.maxBytes,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
