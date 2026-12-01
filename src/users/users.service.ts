import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PaginationQueryDto } from '../common/pagination/dtos/pagination-query.dto';
import { DatabaseService } from '../database/database.service';
import { CreateWorkoutDto } from '../workouts/dto/create-workout.dto';
import { WorkoutsService } from '../workouts/workouts.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UserEntity } from './entities/user.entity';
import { Request } from 'express';
import { plainToInstance } from 'class-transformer';
import { CreateWorkoutBulkDto } from '../workouts/dto/bulk';
import { HashingProvider } from '../common/hashing/hashing.provider';
import { Prisma } from '@prisma/client';

type UniqueConstraintErrorMeta = {
  modelName?: string;
  table?: string;
  driverAdapterError?: {
    cause?: {
      constraint?: { fields?: string[]; index?: string };
    };
  };
};

@Injectable()
export class UsersService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly workoutService: WorkoutsService,
    private readonly hashingProvider: HashingProvider,
  ) {}

  findOne(email: string, throwError?: true): Promise<UserEntity>;
  findOne(email: string, throwError: false): Promise<UserEntity | null>;
  async findOne(
    email: string,
    throwError: boolean = true,
  ): Promise<UserEntity | null> {
    const user = await this.databaseService.user.findUnique({
      where: { email },
      include: { workouts: true },
    });

    if (!user && throwError) throw new NotFoundException('User not found');

    return user;
  }

  async findOneById(id: string): Promise<UserEntity> {
    const user = await this.databaseService.user.findUnique({
      where: { id },
      include: {
        workouts: { include: { exercises: { include: { sets: true } } } },
      },
    });

    if (!user) throw new NotFoundException('User not found');

    return { ...user } as UserEntity;
  }

  async create(createUserDto: CreateUserDto): Promise<UserEntity> {
    const password = await this.hashingProvider.encrypt(createUserDto.password);

    try {
      const user = await this.databaseService.user.create({
        data: {
          ...createUserDto,
          password,
        },
      });

      return plainToInstance(UserEntity, user);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const field = this.getConflictingField(error);
        throw new ConflictException(`${field} is already taken`);
      }
      throw error;
    }
  }

  async update(id: string, updateUserDto: UpdateUserDto): Promise<UserEntity> {
    await this.checkUserExists(id);

    let data = updateUserDto;

    if (updateUserDto.password) {
      const password = await this.hashingProvider.encrypt(
        updateUserDto.password,
      );

      data = {
        ...updateUserDto,
        password,
      };
    }

    const updatedUser = await this.databaseService.user.update({
      where: { id },
      data,
    });

    return plainToInstance(UserEntity, updatedUser);
  }

  async delete(id: string): Promise<void> {
    await this.checkUserExists(id, 'User not found or has been deleted');

    await this.databaseService.user.delete({ where: { id } });
  }

  async findAllWorkouts(
    id: string,
    pagination: PaginationQueryDto,
    request: Request,
  ) {
    await this.checkUserExists(id);
    return this.workoutService.findAll(id, pagination, request);
  }

  async addWorkout(id: string, createWorkoutDto: CreateWorkoutDto) {
    await this.checkUserExists(id);
    return this.workoutService.create(id, createWorkoutDto);
  }

  async addWorkoutBulk(userId: string, dto: CreateWorkoutBulkDto) {
    await this.checkUserExists(userId);
    return this.workoutService.createBulk(userId, dto);
  }

  private async checkUserExists(
    id: string,
    errorMessage?: string,
  ): Promise<void> {
    const userExists = await this.databaseService.user.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!userExists)
      throw new NotFoundException(errorMessage || 'User not found');
  }

  private getConflictingField(
    error: Prisma.PrismaClientKnownRequestError,
  ): string {
    const meta = error.meta as UniqueConstraintErrorMeta | undefined;
    const constraint = meta?.driverAdapterError?.cause?.constraint;

    if (constraint?.fields?.[0]) return constraint.fields[0];

    const table = meta?.table ?? meta?.modelName;
    const prefix = `${table}_`;
    const suffix = '_key';
    const index = constraint?.index;

    if (
      table &&
      index?.startsWith(prefix) &&
      index.endsWith(suffix) &&
      index.length > prefix.length + suffix.length
    ) {
      return index.slice(prefix.length, -suffix.length);
    }

    return 'field';
  }
}
