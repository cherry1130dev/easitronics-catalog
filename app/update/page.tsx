import UploadPage from '../upload/page';

export const metadata = {
  title: 'Developer Catalog Hub | EasiCart (powered by Easitronics)',
  description: 'Add, edit, batch upload, and synchronize engineering project catalog titles across Excel (.xlsx / .csv) and Google Sheets.',
};

export default function UpdatePage() {
  return <UploadPage />;
}
