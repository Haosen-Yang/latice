// iPadOS can report a desktop Mac platform when using the desktop website.
export const appleDevice =
  /^(Mac|iPhone|iPad|iPod)/.test(navigator.platform) || /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
