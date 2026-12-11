export const taskAttachmentMaxMb = 50
export const taskAttachmentMaxBytes = taskAttachmentMaxMb * 1024 * 1024
export const taskAttachmentPartBytes = 4 * 1024 * 1024

const videoExtension = /\.(?:3g2|3gp|asf|avi|divx|flv|m2ts|m4v|mkv|mov|mp4|mpeg|mpg|mts|ogv|ts|vob|webm|wmv)$/i

export function taskAttachmentError(file: { name: string; type: string; size: number }) {
  if (file.type.toLowerCase().startsWith("video/") || videoExtension.test(file.name.trim())) {
    return "Video files cannot be uploaded as task attachments."
  }
  if (file.size <= 0) return "Choose a non-empty file."
  if (file.size > taskAttachmentMaxBytes) return `Each attachment must be ${taskAttachmentMaxMb} MB or smaller.`
  return null
}
