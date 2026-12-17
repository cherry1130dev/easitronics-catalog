import { NextResponse } from 'next/server';
import {
  getGoogleSheetWebhookUrl,
  setGoogleSheetWebhookUrl,
  isDeprecatedFormWebhookUrl,
  getProjects,
  pushToGoogleSheetWebhook,
} from '@/lib/sheets';
import { GOOGLE_SHEET_VIEW_URL } from '@/lib/constants';

export async function GET() {
  try {
    const webhookUrl = getGoogleSheetWebhookUrl();
    return NextResponse.json({
      googleSheetWebhookUrl: webhookUrl,
      isConfigured: Boolean(webhookUrl),
      googleSheetUrl: GOOGLE_SHEET_VIEW_URL,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { webhookUrl, syncAll } = body;

    if (typeof webhookUrl === 'string') {
      if (isDeprecatedFormWebhookUrl(webhookUrl)) {
        return NextResponse.json(
          {
            error:
              'That webhook URL belongs to the Google Form Responses sheet. Please use the Apps Script URL deployed from your Project Catalog Google Sheet instead.',
          },
          { status: 400 }
        );
      }
      setGoogleSheetWebhookUrl(webhookUrl);
    }

    let syncResult = null;
    if (syncAll) {
      const { chronologicalProjects, isFallback } = await getProjects(true);
      if (isFallback) {
        syncResult = {
          success: false,
          message:
            'Could not verify existing rows in the live Google Sheet (offline/fallback mode). Connect to internet and try again to avoid duplicating rows.',
        };
      } else {
        // Only push custom projects not already present in the live Google Sheet
        const missingFromSheet = chronologicalProjects.filter((p) => p.source === 'custom');
        if (missingFromSheet.length === 0) {
          syncResult = {
            success: true,
            message: 'All projects are already synced in your live Google Sheet!',
          };
        } else {
          syncResult = await pushToGoogleSheetWebhook(missingFromSheet);
        }
      }
    }

    const currentUrl = getGoogleSheetWebhookUrl();
    return NextResponse.json({
      success: true,
      googleSheetWebhookUrl: currentUrl,
      isConfigured: Boolean(currentUrl),
      syncResult,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
