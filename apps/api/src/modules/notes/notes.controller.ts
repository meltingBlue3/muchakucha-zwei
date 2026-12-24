import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AccessTokenGuard, type AccessTokenClaims } from '../auth/access-token.guard.js';
import { DeleteVersionQueryDto, deletePrecondition } from '../shared/delete-version.dto.js';
import { NotesService } from './notes.service.js';
import {
  CreateNoteDto,
  NoteLabelsDto,
  NoteListResponseDto,
  NoteResponseDto,
} from './dto/create-note.dto.js';
import { UpdateNoteDto } from './dto/update-note.dto.js';

interface AuthenticatedRequest {
  auth: AccessTokenClaims;
}

// Per-parameter pipes, as in events.controller.ts: an intersection param type
// emits `Object` metadata, which ValidationPipe skips, so a malformed id would
// reach Prisma and surface as a 500.
const uuidParam = new ParseUUIDPipe({ version: '4' });

@ApiTags('notes')
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller('households/:householdId/notes')
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Post()
  @ApiOperation({ operationId: 'createNote' })
  @ApiCreatedResponse({ type: NoteResponseDto })
  create(
    @Req() request: AuthenticatedRequest,
    @Param('householdId', uuidParam) householdId: string,
    @Body() input: CreateNoteDto,
  ): Promise<NoteResponseDto> {
    return this.notesService.create(request.auth.sub, householdId, input);
  }

  @Get()
  @ApiOperation({ operationId: 'listNotes' })
  @ApiOkResponse({ type: NoteListResponseDto })
  list(
    @Req() request: AuthenticatedRequest,
    @Param('householdId', uuidParam) householdId: string,
  ): Promise<NoteListResponseDto> {
    return this.notesService.list(request.auth.sub, householdId);
  }

  @Get(':noteId')
  @ApiOperation({ operationId: 'getNote' })
  @ApiOkResponse({ type: NoteResponseDto })
  getById(
    @Req() request: AuthenticatedRequest,
    @Param('householdId', uuidParam) householdId: string,
    @Param('noteId', uuidParam) noteId: string,
  ): Promise<NoteResponseDto> {
    return this.notesService.getById(request.auth.sub, householdId, noteId);
  }

  @Put(':noteId')
  @ApiOperation({ operationId: 'updateNote' })
  @ApiOkResponse({ type: NoteResponseDto })
  update(
    @Req() request: AuthenticatedRequest,
    @Param('householdId', uuidParam) householdId: string,
    @Param('noteId', uuidParam) noteId: string,
    @Body() input: UpdateNoteDto,
  ): Promise<NoteResponseDto> {
    return this.notesService.update(request.auth.sub, householdId, noteId, input);
  }

  // Pins and labels need no edit version and leave updatedAt alone: they are
  // not edits of the note, so they never turn a body save into a conflict.
  @Put(':noteId/pin')
  @ApiOperation({ operationId: 'pinNote' })
  @ApiOkResponse({ type: NoteResponseDto })
  pin(
    @Req() request: AuthenticatedRequest,
    @Param('householdId', uuidParam) householdId: string,
    @Param('noteId', uuidParam) noteId: string,
  ): Promise<NoteResponseDto> {
    return this.notesService.setPinned(request.auth.sub, householdId, noteId, true);
  }

  @Delete(':noteId/pin')
  @ApiOperation({ operationId: 'unpinNote' })
  @ApiOkResponse({ type: NoteResponseDto })
  unpin(
    @Req() request: AuthenticatedRequest,
    @Param('householdId', uuidParam) householdId: string,
    @Param('noteId', uuidParam) noteId: string,
  ): Promise<NoteResponseDto> {
    return this.notesService.setPinned(request.auth.sub, householdId, noteId, false);
  }

  @Put(':noteId/labels')
  @ApiOperation({ operationId: 'setNoteLabels' })
  @ApiOkResponse({ type: NoteResponseDto })
  setLabels(
    @Req() request: AuthenticatedRequest,
    @Param('householdId', uuidParam) householdId: string,
    @Param('noteId', uuidParam) noteId: string,
    @Body() input: NoteLabelsDto,
  ): Promise<NoteResponseDto> {
    return this.notesService.replaceLabels(request.auth.sub, householdId, noteId, input.labelIds);
  }

  @Delete(':noteId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteNote' })
  @ApiNoContentResponse()
  async delete(
    @Req() request: AuthenticatedRequest,
    @Param('householdId', uuidParam) householdId: string,
    @Param('noteId', uuidParam) noteId: string,
    @Query() query: DeleteVersionQueryDto,
  ): Promise<void> {
    await this.notesService.delete(
      request.auth.sub,
      householdId,
      noteId,
      deletePrecondition(query),
    );
  }
}
