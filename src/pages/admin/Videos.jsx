import { useState } from 'react'
import PageHeader from '../../components/ui/PageHeader'
import StorageOverview from '../../components/admin/StorageOverview'
import UploadForm from '../../components/admin/UploadForm'
import { RecentActivity, StoredVideos, UnfinishedUploads } from '../../components/admin/UploadsList'
import useApi from '../../hooks/useApi'
import useDocumentTitle from '../../hooks/useDocumentTitle'

// Admin only (the /admin routes are wrapped in <RequireAuth role="admin"> and every API call is checked again by the server).
// Phase 6 upload tool + Phase 7 verification / publishing controls, now one section of the Phase 8 dashboard.
export default function AdminVideos() {
  useDocumentTitle('Admin · Videos')
  const [version, setVersion] = useState(0) // bump to refresh every list after something changed
  const [resume, setResume] = useState(null)
  const [activeId, setActiveId] = useState(null)
  const refresh = () => setVersion((v) => v + 1)
  const params = { v: version } // changes the request key, so each list reloads

  const storage = useApi('/storage', params)
  const uploads = useApi('/uploads', { limit: 20, ...params })
  const videos = useApi('/video-assets', { limit: 20, ...params })
  const logs = useApi('/upload-logs', { limit: 8, ...params })

  return (
    <div className="space-y-10">
      <PageHeader title="Videos" subtitle="Upload videos to private S3 storage, verify them and switch playback on. Files go straight from your browser to S3; they are never public." />
      <section aria-labelledby="storage-h">
        <h2 id="storage-h" className="mb-3 text-xl font-extrabold">Storage</h2>
        <StorageOverview storage={storage} />
      </section>
      <section aria-labelledby="upload-h" className="rounded-3xl border border-line bg-surface p-5 sm:p-8">
        <h2 id="upload-h" className="mb-5 text-xl font-extrabold">Upload a video</h2>
        <UploadForm storage={storage} resume={resume} onResumeHandled={() => setResume(null)} onChanged={refresh} onActiveChange={setActiveId} />
      </section>
      <UnfinishedUploads uploads={uploads} onResume={setResume} onChanged={refresh} busyId={resume?.id} activeId={activeId} />
      <StoredVideos videos={videos} onChanged={refresh} />
      <RecentActivity logs={logs} />
    </div>
  )
}
