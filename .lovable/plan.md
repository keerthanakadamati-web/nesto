# Private event gallery and storage management

- Add Gallery / Event Photos for signed-in users and Storage Management for Admin, President and Secretary.
- Use the existing Lovable Cloud storage with a private `apartment-event-photos` bucket. Files belong to LABANYA ENCLAVE, not personal accounts.
- President and legacy Admin manage live albums; Secretary changes remain proposals until President approval. Secretary uploads remain private staging files until approved. Treasurer and owners only see published albums.
- Optimize images before uploading: longest edge 1920 pixels, JPEG quality 78%, orientation-aware decoding, metadata stripping and 480-pixel thumbnails. Validate files, show progress and stored sizes.
- Add protected individual downloads and prepared ZIP downloads; short-lived private links only.
- Measure actual gallery files, thumbnails and staged storage; start with a clearly labeled 1 GB application budget. Show usage history and deduplicated 70/85/95% alerts through existing in-app notification patterns. Overall provider capacity remains unknown; do not purchase services.
- Document separate metadata and photo-file backups and authorized Cloud file retrieval.
- Test separate President, Secretary, Treasurer and Owner accounts, approval boundaries, compression, downloads, budget warnings, failures and persistence. Do not publish without an explicit request.

## Technical approach

Use existing proposal/audit tables and permission RPCs for gallery metadata, a narrowly authorized staging-upload lifecycle, RLS on all gallery tables and private storage objects, and existing authenticated server-function middleware. Validate actual uploaded bytes before accepting metadata. Store measured storage snapshots and recipient-scoped budget notifications.