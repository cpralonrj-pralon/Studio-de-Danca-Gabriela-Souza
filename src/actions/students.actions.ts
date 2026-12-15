"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { normalizeCpf } from "@/lib/school/formatters";
import {
  studentDocumentMetadataSchema,
  studentSchema,
} from "@/lib/validations/school-schemas";
import type { ActionResult } from "./auth.actions";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

export async function upsertStudentAction(
  input: unknown,
  studentId?: string
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("students:manage");
  const parsed = studentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do aluno inválidos.",
    };
  }

  const payload = {
    full_name: parsed.data.full_name,
    birth_date: parsed.data.birth_date || null,
    cpf: normalizeCpf(parsed.data.cpf),
    address: parsed.data.address || null,
    phone: parsed.data.phone || null,
    email: parsed.data.email || null,
    joined_at: parsed.data.joined_at || new Date().toISOString().slice(0, 10),
    notes: parsed.data.notes || null,
    status: parsed.data.status,
  };

  const supabase = await createServerSupabaseClient();

  if (studentId) {
    const { error } = await supabase
      .from("students")
      .update(payload)
      .eq("id", studentId)
      .eq("school_id", ctx.school.id);

    if (error) {
      if (error.message.includes("uq_students_school_cpf")) {
        return { success: false, error: "Já existe outro aluno cadastrado com este CPF." };
      }
      return { success: false, error: error.message };
    }

    await supabase.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: "STUDENT_UPDATED",
      entity_type: "students",
      entity_id: studentId,
      new_data: { full_name: payload.full_name, status: payload.status },
    });

    revalidatePath("/admin/alunos");
    revalidatePath(`/admin/alunos/${studentId}`);
    revalidatePath("/admin/dashboard");
    return { success: true, data: { id: studentId } };
  }

  const { data, error } = await supabase
    .from("students")
    .insert({ ...payload, school_id: ctx.school.id })
    .select("id")
    .single();

  if (error || !data) {
    if (error?.message.includes("uq_students_school_cpf")) {
      return { success: false, error: "Já existe um aluno cadastrado com este CPF." };
    }
    return { success: false, error: error?.message ?? "Erro ao cadastrar aluno." };
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "STUDENT_CREATED",
    entity_type: "students",
    entity_id: data.id,
    new_data: { full_name: payload.full_name, status: payload.status },
  });

  revalidatePath("/admin/alunos");
  revalidatePath("/admin/dashboard");
  return { success: true, data: { id: data.id } };
}

export async function uploadStudentDocumentAction(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("students:manage");

  const parsed = studentDocumentMetadataSchema.safeParse({
    student_id: formData.get("student_id"),
    document_type: formData.get("document_type"),
    title: formData.get("title"),
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Metadados do documento inválidos.",
    };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Selecione um arquivo válido para enviar." };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return { success: false, error: "O arquivo excede o limite máximo de 10 MB." };
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      success: false,
      error: "Formato não permitido. Envie arquivos PDF, JPG, PNG ou WebP.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: student } = await supabase
    .from("students")
    .select("id")
    .eq("id", parsed.data.student_id)
    .eq("school_id", ctx.school.id)
    .single();

  if (!student) {
    return { success: false, error: "Aluno não encontrado." };
  }

  const safeExt =
    file.type === "application/pdf"
      ? "pdf"
      : file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";

  const objectPath = `${ctx.school.id}/${parsed.data.student_id}/${Date.now()}-${crypto.randomUUID()}.${safeExt}`;
  const arrayBuffer = await file.arrayBuffer();

  const { error: uploadError } = await supabase.storage
    .from("student-documents")
    .upload(objectPath, arrayBuffer, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadError) {
    return {
      success: false,
      error: `Falha no upload para o Storage privado: ${uploadError.message}`,
    };
  }

  const { data: docRow, error: insertError } = await supabase
    .from("student_documents")
    .insert({
      school_id: ctx.school.id,
      student_id: parsed.data.student_id,
      document_type: parsed.data.document_type,
      title: parsed.data.title,
      file_path: objectPath,
      mime_type: file.type,
      file_size_bytes: file.size,
      uploaded_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (insertError || !docRow) {
    await supabase.storage.from("student-documents").remove([objectPath]).catch(() => {});
    return { success: false, error: insertError?.message ?? "Erro ao salvar registro do documento." };
  }

  // Se o documento for a foto do aluno, vincula automaticamente em students.photo_path
  if (parsed.data.document_type === "photo") {
    await supabase
      .from("students")
      .update({ photo_path: objectPath })
      .eq("id", parsed.data.student_id)
      .eq("school_id", ctx.school.id);
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "STUDENT_DOCUMENT_UPLOADED",
    entity_type: "student_documents",
    entity_id: docRow.id,
    new_data: {
      student_id: parsed.data.student_id,
      document_type: parsed.data.document_type,
      title: parsed.data.title,
    },
  });

  revalidatePath(`/admin/alunos/${parsed.data.student_id}`);
  return { success: true, data: { id: docRow.id } };
}

export async function getStudentDocumentSignedUrlAction(
  documentId: string
): Promise<ActionResult<{ url: string; title: string }>> {
  const ctx = await requirePermission("students:view");
  const supabase = await createServerSupabaseClient();

  const { data: doc } = await supabase
    .from("student_documents")
    .select("id, title, file_path")
    .eq("id", documentId)
    .eq("school_id", ctx.school.id)
    .single();

  if (!doc) {
    return { success: false, error: "Documento não encontrado ou sem permissão de acesso." };
  }

  const { data, error } = await supabase.storage
    .from("student-documents")
    .createSignedUrl(doc.file_path, 60);

  if (error || !data?.signedUrl) {
    return { success: false, error: "Não foi possível gerar link seguro para o documento." };
  }

  return { success: true, data: { url: data.signedUrl, title: doc.title } };
}

export async function deleteStudentDocumentAction(
  documentId: string,
  studentId: string
): Promise<ActionResult> {
  const ctx = await requirePermission("students:manage");
  const supabase = await createServerSupabaseClient();

  const { data: doc } = await supabase
    .from("student_documents")
    .select("id, file_path, document_type, title")
    .eq("id", documentId)
    .eq("student_id", studentId)
    .eq("school_id", ctx.school.id)
    .single();

  if (!doc) {
    return { success: false, error: "Documento não encontrado." };
  }

  await supabase.storage.from("student-documents").remove([doc.file_path]).catch(() => {});
  const { error } = await supabase
    .from("student_documents")
    .delete()
    .eq("id", documentId)
    .eq("school_id", ctx.school.id);

  if (error) return { success: false, error: error.message };

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "STUDENT_DOCUMENT_DELETED",
    entity_type: "student_documents",
    entity_id: documentId,
    old_data: { title: doc.title, document_type: doc.document_type },
  });

  revalidatePath(`/admin/alunos/${studentId}`);
  return { success: true };
}
