import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/APPs/app.module';
import { Customer } from '../src/Modules/customer/customer.entity';
import { User_bank } from '../src/Modules/users/user.entity';
import { Account } from '../src/Modules/accounts/account.entity';
import { Transaction } from '../src/Modules/transactions/transaction.entity';

describe('Customer HTTP API (disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let user: User_bank;
  const data = {
    fullName: 'Cliente Teste',
    cpf: '52998224725',
    address: 'Rua Exemplo 123',
    phoneNumber: '11999999999',
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    db = app.get(DataSource);
    user = await db.getRepository(User_bank).save({
      email: randomUUID() + '@example.com',
      password: 'test-only',
      cpf: data.cpf,
    });
  });

  afterAll(async () => {
    if (user) await db.getRepository(User_bank).delete(user.id);
    await app?.close();
  });

  it('validates fields and preserves 404 responses', async () => {
    const api = request(app.getHttpServer());
    await api
      .post('/customers')
      .send({ ...data, userId: randomUUID() })
      .expect(404);
    await api
      .post('/customers')
      .send({ ...data, cpf: null, userId: user.id })
      .expect(400);
    await api
      .post('/customers')
      .send({ ...data, cpf: '11144477735', userId: user.id })
      .expect(400);
    await api
      .patch('/customers/' + randomUUID())
      .send({ address: data.address })
      .expect(404);
  });

  it('allows safe changes without exposing credentials or deleting the user', async () => {
    const api = request(app.getHttpServer());
    const dto = { ...data, userId: user.id };
    const created = await api.post('/customers').send(dto).expect(201);
    const id = String(created.body.id);
    const url = '/customers/' + id;
    await api.post('/customers').send(dto).expect(409);
    const one = await api.get(url).expect(200);
    const all = await api.get('/customers').expect(200);
    for (const response of [created, one, all]) {
      expect(response.text).not.toContain('password');
      expect(response.text).not.toContain(data.cpf);
    }
    for (const invalid of [
      { id: randomUUID() },
      { accounts: [] },
      { user: {} },
      { cpf: null },
      { address: '' },
      {},
    ]) {
      await api.patch(url).send(invalid).expect(400);
    }
    await api.patch(url).send({ userId: randomUUID() }).expect(409);
    const updated = await api
      .patch(url)
      .send({ address: 'Rua Nova 500' })
      .expect(200);
    expect(updated.body).toMatchObject({
      id,
      address: 'Rua Nova 500',
      userId: user.id,
    });
    await db.getRepository(User_bank).update(user.id, { customer: { id } });
    try {
      await api.delete(url).expect(409);
      expect(await db.getRepository(User_bank).existsBy({ id: user.id })).toBe(
        true,
      );
    } finally {
      await db.query('UPDATE "user_bank" SET "userId" = NULL WHERE id = $1', [
        user.id,
      ]);
    }
    await api.delete(url).expect(200);
    await api.get(url).expect(404);
    await api.delete(url).expect(404);
    expect(await db.getRepository(User_bank).existsBy({ id: user.id })).toBe(
      true,
    );
  });

  it('keeps accounts and financial history intact on conflict', async () => {
    const api = request(app.getHttpServer());
    const customer = await db.getRepository(Customer).save({
      userId: user.id,
      address: data.address,
      phoneNumber: data.phoneNumber,
      fullName: data.fullName,
    });
    const account = await db
      .getRepository(Account)
      .save({ customer, user, balance: 100 });
    const entry = await db
      .getRepository(Transaction)
      .save({ account, amount: 100, type: 'deposit' });
    try {
      await api.delete('/customers/' + customer.id).expect(409);
      expect(
        await db.getRepository(Customer).existsBy({ id: customer.id }),
      ).toBe(true);
      expect(
        await db.getRepository(Account).findOneBy({ id: account.id }),
      ).toMatchObject({ balance: 100 });
      expect(
        await db.getRepository(Transaction).existsBy({ id: entry.id }),
      ).toBe(true);
    } finally {
      await db.getRepository(Transaction).delete(entry.id);
      await db.getRepository(Account).delete(account.id);
      await db.getRepository(Customer).delete(customer.id);
    }
  });
});
