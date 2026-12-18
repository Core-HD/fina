
import { API_BASE_URL } from '../../config';
import { apiRequest } from './client';
import { useAuthStore } from '../../store/authStore';

interface UploadInit {
  id: string;
  upload_url: string | null;
  method: string;
  headers: Record<string, string>;
  multipart: boolean;
  part_size_bytes: number | null;
  expires_in?: number;
  upload_id?: string;
}

interface MultipartPart {
  part_number: number;
  url: string;
}

interface MultipartCompletePart {
  part_number: number;
  etag: string;
}

const MB = 1024 * 1024;

const MAX_BYTES: Record<string, number> = {
  'image/jpeg': 10 * MB,
  'image/png': 10 * MB,
  'image/webp': 10 * MB,
  'image/gif': 10 * MB,
  'video/mp4': 100 * MB,
  'video/webm': 100 * MB,
  'audio/mpeg': 25 * MB,
  'audio/ogg': 25 * MB,
  'audio/wav': 25 * MB,
  'audio/mp4': 25 * MB,
  'application/pdf': 25 * MB,
  'application/zip': 25 * MB,
};

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

function getFileExtension(file: File): string {
  return file.name.split('.').pop()?.toLowerCase() ?? '';
}

function normalizedType(file: File): string {
  const extension = getFileExtension(file);

  if (extension === 'zip') {
    return 'application/zip';
  }

  const browserType =
    file?.type?.split(';')[0]?.trim().toLowerCase() ?? '';

  if (browserType) {
    return browserType;
  }

  return MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
}

async function s3Fetch(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const response = await fetch(url, init);

  if (!response.ok) {
    const responseText = await response.text().catch(() => '');

    console.error('[MEDIA UPLOAD] S3 error:', {
      status: response.status,
      response: responseText,
    });

    throw new Error(`STORAGE_${response.status}`);
  }

  return response;
}

export async function uploadAvatar(
  file: File,
  token: string,
): Promise<string> {
  const mediaId = await uploadMediaFile(file, 'avatar', token);

  await apiRequest(
    `/api/v1/media/avatar?media_id=${encodeURIComponent(mediaId)}`,
    {
      method: 'PUT',
      token,
    },
  );

  return mediaId;
}

export async function getChatAvatarUrl(
  chatId: string,
  token: string | null,
): Promise<string | null> {
  try {
    const result = await apiRequest(
      `/api/v1/media/${encodeURIComponent(chatId)}/avatar`,
      { token },
    ) as { avatar_url?: string };

    return result.avatar_url ?? null;
  } catch {
    return null;
  }
}

export async function getAvatarUrl(
  userId: number,
  token: string | null,
): Promise<string | null> {
  try {
    const result = await apiRequest(
      `/api/v1/media/avatar/${userId}`,
      { token },
    ) as { avatar_url?: string };

    return result.avatar_url ?? null;
  } catch {
    return null;
  }
}

export async function removeAvatar(
  token: string | null,
): Promise<void> {
  await apiRequest(
    '/api/v1/media/avatar',
    {
      method: 'DELETE',
      token,
    },
  );
}

export async function uploadMediaFile(
  file: File,
  purpose: 'avatar' | 'attachment' = 'attachment',
  token = useAuthStore.getState().token ?? '',
  onProgress?: (progress: number) => void,
): Promise<string> {
  const contentType = normalizedType(file);
  const maxBytes = MAX_BYTES[contentType];

  console.log('[MEDIA UPLOAD] Starting:', {
    filename: file.name,
    browserType: file.type,
    contentType,
    size: file.size,
    purpose,
  });

  if (!maxBytes) {
    throw new Error(`UNSUPPORTED_FILE_TYPE: ${contentType}`);
  }

  if (file.size <= 0) {
    throw new Error('EMPTY_FILE');
  }

  if (file.size > maxBytes) {
    throw new Error('FILE_TOO_LARGE');
  }

  if (purpose === 'avatar' && !contentType.startsWith('image/')) {
    throw new Error('AVATAR_MUST_BE_IMAGE');
  }

  console.log('[MEDIA UPLOAD] Requesting upload-init');

  const init = await apiRequest(
    '/api/v1/media/upload-init',
    {
      method: 'POST',
      token,
      body: {
        filename: file.name,
        content_type: contentType,
        size_bytes: file.size,
        purpose,
      },
    },
  ) as UploadInit;

  console.log('[MEDIA UPLOAD] Init response:', init);

  if (!init.id) {
    throw new Error('MEDIA_ID_MISSING');
  }

  if (init.multipart) {
    const partSize = init.part_size_bytes;

    if (!partSize || partSize <= 0) {
      throw new Error('PART_SIZE_MISSING');
    }

    const count = Math.ceil(file.size / partSize);

    const partNumbers = Array.from(
      { length: count },
      (_, index) => index + 1,
    );

    const signed = await apiRequest(
      `/api/v1/media/${init.id}/multipart/parts`,
      {
        method: 'POST',
        token,
        body: partNumbers,
      },
    ) as {
      parts: MultipartPart[];
    };

    const parts = [...signed.parts].sort(
      (a, b) => a.part_number - b.part_number,
    );

    const completed: MultipartCompletePart[] = [];

    for (const part of parts) {
      const start = (part.part_number - 1) * partSize;
      const end = Math.min(start + partSize, file.size);
      const chunk = file.slice(start, end);

      const response = await s3Fetch(part.url, {
        method: 'PUT',
        body: chunk,
      });

      const etag = response.headers
        .get('ETag')
        ?.replace(/^"|"$/g, '');

      if (!etag) {
        throw new Error('S3_ETAG_MISSING');
      }

      completed.push({
        part_number: part.part_number,
        etag,
      });

      onProgress?.(
        Math.round((completed.length / count) * 85),
      );
    }

    await apiRequest(
      `/api/v1/media/${init.id}/multipart/complete`,
      {
        method: 'POST',
        token,
        body: {
          parts: completed,
        },
      },
    );

    onProgress?.(100);

    return init.id;
  }

  if (!init.upload_url) {
    throw new Error('UPLOAD_URL_MISSING');
  }

  const form = new FormData();

  Object.entries(init.headers).forEach(([key, value]) => {
    form.append(key, value);
  });

  form.append('file', file);

  await s3Fetch(init.upload_url, {
    method: 'POST',
    body: form,
  });

  onProgress?.(85);

  await apiRequest(
    `/api/v1/media/${init.id}/complete`,
    {
      method: 'POST',
      token,
    },
  );

  onProgress?.(100);

  return init.id;
}

export const uploadMedia = (
  file: File,
  token: string,
  onProgress?: (progress: number) => void,
) => {
  return uploadMediaFile(file, 'attachment', token, onProgress);
};

export async function uploadMediaFiles(
  files: File[],
  token: string,
  onProgress?: (fileIndex: number, progress: number) => void,
): Promise<string[]> {
  return Promise.all(
    files.map((file, index) =>
      uploadMediaFile(
        file,
        'attachment',
        token,
        (progress) => onProgress?.(index, progress),
      ),
    ),
  );
}

export async function sendUploadedMessage(
  token: string,
  chatId: string,
  content: string,
  attachmentIds: string[],
  replyToId: string | null,
) {
  const { parseMessage } = await import('./parsers');

  const payload = await apiRequest(
    `/api/v1/messages/${chatId}/send-message/`,
    {
      method: 'POST',
      token,
      body: {
        content,
        attachment_ids: attachmentIds,
        reply_to_id: replyToId,
      },
    },
  );

  return parseMessage(payload);
}

export async function fetchMediaUrl(
  mediaId: string,
  preview = false,
): Promise<string> {
  const token = useAuthStore.getState().token;

  const result = await apiRequest(
    `/api/v1/media/${mediaId}/${preview ? 'preview-url' : 'url'}`,
    { token },
  ) as {
    download_url: string;
  };

  return result.download_url;
}

export async function fetchMediaPreview(
  mediaId: string,
): Promise<string> {
  try {
    return await fetchMediaUrl(mediaId, true);
  } catch {
    // Если миниатюры нет, используем оригинал.
    return fetchMediaUrl(mediaId, false);
  }
}

export { API_BASE_URL };
