import React from "react";
import { DeveloperHqApp } from "../../../../components/DeveloperHqApp";

export default async function AdminEmpresaDetailPage({
  params
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DeveloperHqApp initialModule="empresas" initialOrgId={id} />;
}
