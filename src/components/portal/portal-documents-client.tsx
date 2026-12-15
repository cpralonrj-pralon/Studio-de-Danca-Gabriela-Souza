"use client";

import { useState } from "react";
import { Download, FileLock2 } from "lucide-react";
import { toast } from "sonner";
import { getPortalDocumentSignedUrlAction } from "@/actions/portal.actions";
import { formatDateTimeBR } from "@/lib/formatters";
import type { PortalDocumentItem } from "@/lib/queries/portal";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function PortalDocumentsClient({ documents }: { documents: PortalDocumentItem[] }) {
  const [loadingId, setLoadingId] = useState<string | null>(null);

  async function handleOpen(docId: string) {
    setLoadingId(docId);
    const res = await getPortalDocumentSignedUrlAction(docId);
    setLoadingId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    window.open(res.data.url, "_blank", "noopener,noreferrer");
  }

  return (
    <Card>
      <CardContent className="p-0">
        {documents.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            <FileLock2 className="mx-auto mb-2 h-6 w-6 opacity-50" />
            Nenhum documento disponível para os alunos vinculados.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Documento</TableHead>
                <TableHead>Aluno</TableHead>
                <TableHead>Enviado em</TableHead>
                <TableHead className="text-right">Acesso Seguro</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((doc) => (
                <TableRow key={doc.id}>
                  <TableCell className="text-xs">
                    <p className="font-semibold">{doc.title}</p>
                    <p className="text-muted-foreground">{doc.file_name}</p>
                  </TableCell>
                  <TableCell className="text-xs">{doc.student_name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDateTimeBR(doc.created_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={loadingId === doc.id}
                      onClick={() => handleOpen(doc.id)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {loadingId === doc.id ? "Gerando link..." : "Baixar (60s)"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
