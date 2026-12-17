import { NextResponse } from 'next/server';
import {
  getProjects,
  addProject,
  addProjectsBatch,
  updateProject,
  resetProjectOverride,
  deleteProject,
  projectsToCSV,
  projectsToXLSXBuffer,
} from '@/lib/sheets';
import { Project } from '@/lib/types';

function buildExcelStatusMessage(baseMsg: string, result: { xlsxUpdated?: boolean; csvUpdated?: boolean; excelWarning?: string }): string {
  if (result.xlsxUpdated === false && result.excelWarning) {
    return `${baseMsg} (${result.excelWarning})`;
  }
  return baseMsg;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get('refresh') === 'true';
    const exportFormat = searchParams.get('export');

    const data = await getProjects(forceRefresh || Boolean(exportFormat));

    if (exportFormat === 'xlsx') {
      const exportList = data.chronologicalProjects || data.projects;
      const buffer = projectsToXLSXBuffer(exportList);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="easitronics_project_catalog_${new Date().toISOString().slice(0, 10)}.xlsx"`,
        },
      });
    }

    if (exportFormat === 'csv') {
      const exportList = data.chronologicalProjects || data.projects;
      const csv = projectsToCSV(exportList);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="easitronics_project_catalog_${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return NextResponse.json(data);
  } catch (error: any) {
    return NextResponse.json(
      {
        error: 'Failed to fetch project catalog',
        details: error?.message,
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    // Batch upload (CSV / Excel)
    if (Array.isArray(body.projects)) {
      const validIncoming = body.projects
        .filter((p: any) => p && String(p.title || '').trim().length > 0)
        .map((p: any) => ({
          title: String(p.title).trim(),
          domain: Array.isArray(p.domain) ? p.domain.join(', ') : String(p.domain || 'IoT').trim() || 'IoT',
          branch: Array.isArray(p.branch) ? p.branch.join(', ') : String(p.branch || 'ECE').trim() || 'ECE',
          type: (String(p.type || '').trim().toLowerCase() === 'product' ? 'Product' : 'Prototype') as 'Product' | 'Prototype',
          price: Math.round(parseFloat(String(p.price ?? '').replace(/[^0-9.]/g, ''))) || 10000,
          description: String(p.description || '').trim(),
          demoVideoUrl: p.demoVideoUrl ? String(p.demoVideoUrl).trim() : undefined,
          tags: Array.isArray(p.tags)
            ? p.tags.map((t: any) => String(t).trim()).filter(Boolean)
            : typeof p.tags === 'string'
            ? p.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
            : [],
          featured: Boolean(p.featured),
        }));

      if (validIncoming.length === 0) {
        return NextResponse.json(
          { error: 'No valid projects with titles found in upload.' },
          { status: 400 }
        );
      }

      const result = await addProjectsBatch(validIncoming);
      return NextResponse.json({
        success: true,
        message: buildExcelStatusMessage(
          `Successfully imported ${result.added.length} projects. Excel sheet (.xlsx & .csv) automatically updated!`,
          result
        ),
        added: result.added,
        excelUpdated: result.excelUpdated,
        csvUpdated: result.csvUpdated,
        xlsxUpdated: result.xlsxUpdated,
        excelWarning: result.excelWarning,
        sheetSynced: result.sheetSynced,
        sheetMessage: result.sheetMessage,
      });
    }

    const branchVal = Array.isArray(body.branch)
      ? body.branch.join(', ')
      : String(body.branch || '').trim();
    const domainVal = Array.isArray(body.domain)
      ? body.domain.join(', ')
      : String(body.domain || '').trim();

    // Single project upload
    if (!body.title || !String(body.title).trim() || !branchVal || !domainVal) {
      return NextResponse.json(
        { error: 'Title, Branch, and Domain are required fields.' },
        { status: 400 }
      );
    }

    const result = await addProject({
      title: String(body.title).trim(),
      domain: domainVal,
      branch: branchVal,
      type: body.type === 'Product' ? 'Product' : 'Prototype',
      price: Math.round(parseFloat(String(body.price ?? '').replace(/[^0-9.]/g, ''))) || 10000,
      description: String(body.description || '').trim(),
      demoVideoUrl: body.demoVideoUrl ? String(body.demoVideoUrl).trim() : undefined,
      tags: Array.isArray(body.tags)
        ? body.tags.map((t: any) => String(t).trim()).filter(Boolean)
        : typeof body.tags === 'string'
        ? body.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
        : [],
      featured: Boolean(body.featured),
    });

    return NextResponse.json({
      success: true,
      message: buildExcelStatusMessage(
        'Project successfully added to catalog & Excel sheet automatically updated!',
        result
      ),
      project: result.project,
      excelUpdated: result.excelUpdated,
      csvUpdated: result.csvUpdated,
      xlsxUpdated: result.xlsxUpdated,
      excelWarning: result.excelWarning,
      sheetSynced: result.sheetSynced,
      sheetMessage: result.sheetMessage,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: 'Failed to add project', details: error?.message },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();

    if (!body.id) {
      return NextResponse.json(
        { error: 'Project ID is required for editing.' },
        { status: 400 }
      );
    }

    if (!body.title || !String(body.title).trim()) {
      return NextResponse.json(
        { error: 'Project title cannot be empty.' },
        { status: 400 }
      );
    }

    const branchVal = Array.isArray(body.branch)
      ? body.branch.join(', ')
      : body.branch !== undefined
      ? String(body.branch).trim()
      : 'ECE';
    const domainVal = Array.isArray(body.domain)
      ? body.domain.join(', ')
      : body.domain !== undefined
      ? String(body.domain).trim()
      : 'IoT';

    const updatePayload: Partial<Project> & { id: string; originalTitle?: string } = {
      id: body.id,
      originalTitle: body.originalTitle?.trim(),
      title: String(body.title).trim(),
      domain: domainVal,
      branch: branchVal,
      type: body.type === 'Product' ? 'Product' : 'Prototype',
      price:
        typeof body.price === 'number'
          ? Math.round(body.price)
          : Math.round(parseFloat(String(body.price ?? '').replace(/[^0-9.]/g, ''))) || 10000,
      description: body.description !== undefined ? String(body.description).trim() : undefined,
      demoVideoUrl:
        body.demoVideoUrl !== undefined ? (String(body.demoVideoUrl).trim() || undefined) : undefined,
      tags: Array.isArray(body.tags)
        ? body.tags.map((t: any) => String(t).trim()).filter(Boolean)
        : typeof body.tags === 'string'
        ? body.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
        : [],
      featured: Boolean(body.featured),
    };

    const result = await updateProject(updatePayload);

    let message = `Project "${result.project.title}" updated successfully!`;
    if (result.sheetSynced) {
      message += ' Live Google Sheet automatically updated.';
    } else if (result.xlsxUpdated && result.csvUpdated) {
      message += ' Excel file (.xlsx & .csv) updated.';
    } else if (result.excelWarning) {
      message += ` (${result.excelWarning})`;
    }

    return NextResponse.json({
      success: true,
      message,
      project: result.project,
      excelUpdated: result.excelUpdated,
      csvUpdated: result.csvUpdated,
      xlsxUpdated: result.xlsxUpdated,
      excelWarning: result.excelWarning,
      sheetSynced: result.sheetSynced,
      sheetMessage: result.sheetMessage,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: 'Failed to update project', details: error?.message },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const title = searchParams.get('title') || undefined;
    const action = searchParams.get('action') || 'delete';

    if (!id) {
      return NextResponse.json({ error: 'Project ID is required' }, { status: 400 });
    }

    if (action === 'reset') {
      const result = await resetProjectOverride(id, title);
      return NextResponse.json({
        success: result.success,
        message: result.success
          ? 'Project reset to original sheet values.'
          : 'No customized overrides found for this project.',
        excelUpdated: result.excelUpdated,
        csvUpdated: result.csvUpdated,
        xlsxUpdated: result.xlsxUpdated,
      });
    }

    const result = await deleteProject(id, title);
    return NextResponse.json({
      success: result.success,
      message: buildExcelStatusMessage(
        result.message || 'Project permanently deleted.',
        result
      ),
      excelUpdated: result.excelUpdated,
      csvUpdated: result.csvUpdated,
      xlsxUpdated: result.xlsxUpdated,
      excelWarning: result.excelWarning,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: 'Failed to delete project', details: error?.message },
      { status: 500 }
    );
  }
}
