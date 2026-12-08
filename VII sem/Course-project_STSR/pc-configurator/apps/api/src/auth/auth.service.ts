import { ConflictException, Injectable, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { User } from './user.entity';
import { LoginDto, RegisterDto, UpdateProfileDto } from './dto';
import { RealtimeEventsService } from '../realtime/realtime-events.service';

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly events: RealtimeEventsService,
  ) {}

  async onModuleInit(): Promise<void> {
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!email || !password) return;
    const existing = await this.users.findOne({ where: { email } });
    if (existing) {
      if (existing.role !== 'ADMIN') {
        existing.role = 'ADMIN';
        await this.users.save(existing);
      }
      return;
    }
    const admin = this.users.create({ email, displayName: 'Администратор', passwordHash: await bcrypt.hash(password, 12), role: 'ADMIN' });
    await this.users.save(admin);
  }

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    if (await this.users.findOne({ where: { email } })) throw new ConflictException('Пользователь с таким email уже зарегистрирован');
    const displayName = dto.displayName?.trim() || email.split('@')[0];
    const user = this.users.create({ email, displayName, passwordHash: await bcrypt.hash(dto.password, 12), role: 'USER' });
    await this.users.save(user);
    this.events.publish('administration');
    return this.issueToken(user);
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.users.createQueryBuilder('user').addSelect('user.passwordHash').where('user.email = :email', { email }).getOne();
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) throw new UnauthorizedException('Неверный email или пароль');
    return this.issueToken(user);
  }

  async getProfile(userId: string) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Пользователь не найден');
    return this.publicUser(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.users.createQueryBuilder('user').addSelect('user.passwordHash').where('user.id = :userId', { userId }).getOne();
    if (!user) throw new UnauthorizedException('Пользователь не найден');
    const email = dto.email?.trim().toLowerCase();
    const changesCredentials = (email && email !== user.email) || Boolean(dto.newPassword);
    if (changesCredentials && (!dto.currentPassword || !(await bcrypt.compare(dto.currentPassword, user.passwordHash)))) {
      throw new UnauthorizedException('Введите текущий пароль, чтобы изменить почту или пароль');
    }
    if (email && email !== user.email) {
      const existing = await this.users.findOne({ where: { email } });
      if (existing) throw new ConflictException('Пользователь с таким email уже зарегистрирован');
      user.email = email;
    }
    if (dto.displayName?.trim()) user.displayName = dto.displayName.trim();
    if (dto.newPassword) user.passwordHash = await bcrypt.hash(dto.newPassword, 12);
    if (dto.avatarUrl !== undefined) user.avatarUrl = dto.avatarUrl || null;
    await this.users.save(user);
    this.events.publish('profile', userId);
    this.events.publish('administration');
    return this.issueToken(user);
  }

  private async issueToken(user: User) {
    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email, role: user.role });
    return { accessToken, user: this.publicUser(user) };
  }

  private publicUser(user: User) {
    return { id: user.id, email: user.email, displayName: user.displayName, avatarUrl: user.avatarUrl, role: user.role };
  }
}
