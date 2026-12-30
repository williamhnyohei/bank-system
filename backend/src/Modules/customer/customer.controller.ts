import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  ValidationPipe,
} from '@nestjs/common';
import { CustomerService } from './customer.service';
import { CreateCustomerDto } from './dto/customer.dto';

const validateCustomer = (partial = false) =>
  new ValidationPipe({
    expectedType: CreateCustomerDto,
    whitelist: true,
    forbidNonWhitelisted: true,
    skipUndefinedProperties: partial,
  });

@Controller('customers')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  @Post()
  create(@Body(validateCustomer()) data: CreateCustomerDto) {
    return this.customerService.createCustomer(data);
  }

  @Get()
  findAll() {
    return this.customerService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.customerService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(validateCustomer(true)) data: Partial<CreateCustomerDto>,
  ) {
    return this.customerService.update(id, data);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.customerService.remove(id);
  }
}
