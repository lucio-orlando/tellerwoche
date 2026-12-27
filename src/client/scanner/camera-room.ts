/**
 * The room inside the camera for what it shows. On a phone, the way back and the name of the page lie above it, in two
 * rows with large text, and the list covers its lower edge. On wide screens, only the light lies above it.
 */
export const CAMERA_ROOM =
  "pt-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] @max-[9rem]:pt-[calc(max(0.75rem,env(safe-area-inset-top))+5.75rem)] pr-safe-4 pb-10 pl-safe-4 wide:px-6 wide:pt-16 wide:pb-6";
