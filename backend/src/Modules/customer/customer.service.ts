import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { Customer } from './customer.entity';
import { CreateCustomerDto } from './dto/customer.dto';
import { User_bank } from '../users/user.entity';
import { Account } from '../accounts/account.entity';

@Injectable()
export class CustomerService {
  constructor(
    @InjectRepository(Customer)
    private readonly customers: Repository<Customer>,
    @InjectRepository(User_bank)
    private readonly users: Repository<User_bank>,
  ) {}

  private async checkOwner(userId: string, cpf: string) {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, cpf: true },
      loadEagerRelations: false,
    });
    if (!user) throw new NotFoundException('Usuário não encontrado.');
    if (user.cpf !== cpf) {
      throw new BadRequestException('CPF incompatível com o usuário.');
    }
  }

  async createCustomer(data: CreateCustomerDto): Promise<Customer> {
    const { fullName, address, phoneNumber, userId, cpf } = data;
    await this.checkOwner(userId, cpf);
    try {
      return await this.customers.save(
        this.customers.create({ fullName, address, phoneNumber, userId }),
      );
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        error.driverError.code === '23505'
      ) {
        throw new ConflictException('Usuário já possui cliente.');
      }
      throw error;
    }
  }

  async findOne(id: string): Promise<Customer> {
    const customer = await this.customers.findOneBy({ id });
    if (!customer) throw new NotFoundException('Cliente não encontrado.');
    return customer;
  }

  findAll(): Promise<Customer[]> {
    return this.customers.find();
  }

  async update(
    id: string,
    data: Partial<CreateCustomerDto>,
  ): Promise<Customer> {
    const customer = await this.findOne(id);
    if (data.userId !== undefined && data.userId !== customer.userId) {
      throw new ConflictException('Não é permitido transferir a titularidade.');
    }
    if (data.cpf !== undefined)
      await this.checkOwner(customer.userId, data.cpf);
    const changes: Partial<Customer> = {};
    if (data.fullName !== undefined) changes.fullName = data.fullName;
    if (data.address !== undefined) changes.address = data.address;
    if (data.phoneNumber !== undefined) changes.phoneNumber = data.phoneNumber;
    if (!Object.keys(changes).length) {
      throw new BadRequestException('Informe ao menos um campo editável.');
    }
    await this.customers.update(id, changes);
    return this.findOne(id);
  }

  async remove(id: string): Promise<void> {
    await this.customers.manager.transaction(async (tx) => {
      const customer = await tx.findOne(Customer, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!customer) throw new NotFoundException('Cliente não encontrado.');

      // Lock the parent before checking references so a concurrent FK insert cannot race the delete.
      if (await tx.existsBy(Account, { customer: { id } })) {
        throw new ConflictException('Cliente possui contas vinculadas.');
      }
      // Older databases also have an inverse cascading FK on user_bank.
      if (await tx.existsBy(User_bank, { customer: { id } })) {
        throw new ConflictException(
          'Cliente referenciado pelo cadastro de usuário.',
        );
      }
      await tx.delete(Customer, id);
    });
  }
}
