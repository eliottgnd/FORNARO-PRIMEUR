import { NextResponse } from "next/server";
import { prisma } from "@/lib/auth/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { PAID_STATUSES } from "@/lib/orders/status";

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  return !!session && session.user?.role === "ADMIN";
}

const DAY = 24 * 60 * 60 * 1000;

/** Quantités par produit pour les commandes payées et non annulées correspondant au filtre. */
async function quantitiesByProduct(orderWhere: Record<string, unknown>) {
  const rows = await prisma.orderItem.groupBy({
    by: ["productId"],
    _sum: { quantity: true },
    where: {
      order: { paymentStatus: { in: PAID_STATUSES }, status: { not: "annulee" }, ...orderWhere },
    },
  });
  return new Map(rows.map((r) => [r.productId, r._sum.quantity ?? 0]));
}

export async function GET() {
  try {
    if (!(await checkAdmin())) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const now = Date.now();
    const [products, toPrepare, sold7, sold30] = await Promise.all([
      prisma.product.findMany({
        select: { id: true, name: true, category: true, unit: true, price: true, stockQuantity: true, updatedAt: true },
        orderBy: { name: "asc" },
      }),
      // Commandes payées pas encore livrées : à préparer
      quantitiesByProduct({ status: { notIn: ["annulee", "terminee"] } }),
      quantitiesByProduct({ createdAt: { gte: new Date(now - 7 * DAY) } }),
      quantitiesByProduct({ createdAt: { gte: new Date(now - 30 * DAY) } }),
    ]);

    return NextResponse.json(
      products.map((p) => ({
        ...p,
        toPrepare: toPrepare.get(p.id) ?? 0,
        sold7d: sold7.get(p.id) ?? 0,
        sold30d: sold30.get(p.id) ?? 0,
        stockValue: Math.max(0, p.stockQuantity) * p.price,
      })),
    );
  } catch (error) {
    console.error("GET_STOCK_SUMMARY_ERROR:", error);
    return NextResponse.json({ message: "Internal server error" }, { status: 500 });
  }
}
