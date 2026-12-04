import { Top } from "@/components/Top";
import { PostEditor } from "@/components/mkt/PostEditor";
import { POSTS } from "@/lib/mkt-demo";

export const dynamic = "force-dynamic";

export default async function NewPost({ searchParams }: { searchParams: Promise<{ kw?: string; edit?: string }> }) {
  const sp = await searchParams;
  const p = sp.edit ? POSTS.find((x) => x.slug === sp.edit) : undefined;
  return (
    <>
      <Top title={p ? "แก้ไขบทความ" : "เขียนบทความ"} sub="มีตัวช่วย SEO / AEO ระหว่างเขียน · เผยแพร่แล้วยิงขึ้น thaolai.com/blog" />
      <div className="view">
        <p className="demo-note">ปุ่มบันทึก/เผยแพร่ยังไม่ทำงาน (รอ API ฝั่ง thaolai.com) · ตอนนี้ร่างจะถูกจำไว้ในเครื่องนี้ชั่วคราว</p>
        <PostEditor init={{ keyword: sp.kw ?? p?.kw ?? "", title: p?.title ?? "", slug: p?.slug ?? "", category: p?.cat ?? "คู่มือเจ้าของห้อง" }} />
      </div>
    </>
  );
}
