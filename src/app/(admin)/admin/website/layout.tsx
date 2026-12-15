import { CmsSubnav } from "@/components/cms/cms-subnav";
import { requireCmsPermission } from "@/lib/cms/server-permissions";

export default async function WebsiteCmsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCmsPermission("website.view");

  return (
    <div className="space-y-6">
      <CmsSubnav permissions={ctx.cmsPermissionsList} />
      {children}
    </div>
  );
}
