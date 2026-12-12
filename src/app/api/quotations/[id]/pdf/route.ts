import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getRequestUser } from "@/lib/server/context";
import {
  quotationDocumentHeaders,
  renderQuotationDocument,
} from "@/lib/server/quotation-document";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await getRequestUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });

  // Row Level Security decides whether this user may see the quotation.
  const document = await renderQuotationDocument(
    supabase,
    id,
    new URL(request.url).searchParams,
  );
  if (!document) return new NextResponse("Not found", { status: 404 });

  return new NextResponse(document.html, {
    status: 200,
    headers: quotationDocumentHeaders(document.nonce),
  });
}
