import { Module } from "@nestjs/common";
import { TossModule } from "../payments/toss/toss.module";
import { CLOCK, type Clock } from "./clock";
import { ShopController } from "./shop.controller";
import { ShopService } from "./shop.service";

@Module({
  imports: [TossModule],
  controllers: [ShopController],
  providers: [
    ShopService,
    { provide: CLOCK, useValue: (() => new Date()) satisfies Clock },
  ],
  exports: [ShopService],
})
export class ShopModule {}
