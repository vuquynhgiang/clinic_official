import { redirect } from "next/navigation";

export default async function InventoryPage() {
  redirect("/inventory/medicines");
}
