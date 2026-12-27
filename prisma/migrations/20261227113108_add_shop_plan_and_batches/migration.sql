-- CreateTable
CREATE TABLE "ShopPlan" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "planKey" TEXT NOT NULL DEFAULT 'free',
    "monthlyLimit" INTEGER NOT NULL DEFAULT 10,
    "usedCredits" INTEGER NOT NULL DEFAULT 0,
    "periodStart" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "CreativeBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productTitle" TEXT NOT NULL,
    "productHandle" TEXT,
    "productImage" TEXT,
    "priceLabel" TEXT,
    "inventoryCount" INTEGER NOT NULL DEFAULT 0,
    "format" TEXT NOT NULL DEFAULT '1:1',
    "reviewQuote" TEXT,
    "complianceJson" TEXT NOT NULL,
    "variantsJson" TEXT NOT NULL,
    "slidesJson" TEXT NOT NULL,
    "adCopyJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "CreativeBatch_shop_createdAt_idx" ON "CreativeBatch"("shop", "createdAt");
