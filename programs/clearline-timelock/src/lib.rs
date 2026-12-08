use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    msg,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction,
    sysvar::Sysvar,
};

entrypoint!(process_instruction);

/// Official PREDICT pm-AMM Program ID on Solana Devnet.
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

/// PREDICT pm-AMM Anchor discriminators (verified from scripts/pm_amm_idl.json).
const PM_AMM_INIT_MARKET_DISC: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];
const PM_AMM_RESOLVE_MARKET_DISC: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];

/// ClearLine Timelock instruction tags (1-byte tag for lean native Borsh parsing).
const IX_CREATE_LOCKED_MARKET: u8 = 0;
const IX_RESOLVE_LOCKED_MARKET: u8 = 1;

/// ControllerState PDA account magic & fixed byte size.
const STATE_MAGIC: [u8; 8] = *b"CLTIMELK";
const STATE_SIZE: usize = 148;
const SEED_CONTROLLER: &[u8] = b"controller";
const SEED_AUTHORITY: &[u8] = b"authority";

/// Custom error codes (6100+ so they never collide with pm-AMM 6000..6054).
const ERR_INVALID_TIMELOCK: u32 = 6100;
const ERR_UNAUTHORIZED_RESOLVER: u32 = 6101;
const ERR_RESOLUTION_TOO_EARLY: u32 = 6102;
const ERR_WRONG_CANDLE_WINDOW: u32 = 6103;
const ERR_ALREADY_RESOLVED: u32 = 6104;
const ERR_INVALID_PDA: u32 = 6105;
const ERR_INVALID_PM_AMM_PROGRAM: u32 = 6106;
const ERR_INVALID_INSTRUCTION_DATA: u32 = 6107;

/// Temporary lamports transferred to 0-byte `market_authority` PDA to pay for
/// pm-AMM's 6 created accounts (market, yes_mint, no_mint, vault, 2x Metaplex metadata).
/// All unused surplus is swept straight back to `payer` in the same instruction.
const INIT_FUNDING_LAMPORTS: u64 = 45_000_000;

struct ControllerState {
    market: Pubkey,
    market_authority: Pubkey,
    resolver: Pubkey,
    trading_cutoff_ts: i64,
    resolve_after_ts: i64,
    expected_candle_open_ms: i64,
    strike_e6: u64,
    resolved: bool,
    winning_side: u8, // 0 = unresolved, 1 = YES, 2 = NO
    observed_mark_close_e6: u64,
    controller_bump: u8,
    authority_bump: u8,
}

impl ControllerState {
    fn pack(&self, dst: &mut [u8]) -> Result<(), ProgramError> {
        if dst.len() < STATE_SIZE {
            return Err(ProgramError::AccountDataTooSmall);
        }
        dst[0..8].copy_from_slice(&STATE_MAGIC);
        dst[8..40].copy_from_slice(self.market.as_ref());
        dst[40..72].copy_from_slice(self.market_authority.as_ref());
        dst[72..104].copy_from_slice(self.resolver.as_ref());
        dst[104..112].copy_from_slice(&self.trading_cutoff_ts.to_le_bytes());
        dst[112..120].copy_from_slice(&self.resolve_after_ts.to_le_bytes());
        dst[120..128].copy_from_slice(&self.expected_candle_open_ms.to_le_bytes());
        dst[128..136].copy_from_slice(&self.strike_e6.to_le_bytes());
        dst[136] = if self.resolved { 1 } else { 0 };
        dst[137] = self.winning_side;
        dst[138..146].copy_from_slice(&self.observed_mark_close_e6.to_le_bytes());
        dst[146] = self.controller_bump;
        dst[147] = self.authority_bump;
        Ok(())
    }

    fn unpack(src: &[u8]) -> Result<Self, ProgramError> {
        if src.len() < STATE_SIZE || src[0..8] != STATE_MAGIC {
            return Err(ProgramError::InvalidAccountData);
        }
        Ok(Self {
            market: Pubkey::new_from_array(src[8..40].try_into().unwrap()),
            market_authority: Pubkey::new_from_array(src[40..72].try_into().unwrap()),
            resolver: Pubkey::new_from_array(src[72..104].try_into().unwrap()),
            trading_cutoff_ts: i64::from_le_bytes(src[104..112].try_into().unwrap()),
            resolve_after_ts: i64::from_le_bytes(src[112..120].try_into().unwrap()),
            expected_candle_open_ms: i64::from_le_bytes(src[120..128].try_into().unwrap()),
            strike_e6: u64::from_le_bytes(src[128..136].try_into().unwrap()),
            resolved: src[136] != 0,
            winning_side: src[137],
            observed_mark_close_e6: u64::from_le_bytes(src[138..146].try_into().unwrap()),
            controller_bump: src[146],
            authority_bump: src[147],
        })
    }
}

pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    instruction_data: &[u8],
) -> ProgramResult {
    let (&tag, rest) = instruction_data
        .split_first()
        .ok_or(ProgramError::Custom(ERR_INVALID_INSTRUCTION_DATA))?;

    match tag {
        IX_CREATE_LOCKED_MARKET => process_create_locked_market(program_id, accounts, rest),
        IX_RESOLVE_LOCKED_MARKET => process_resolve_locked_market(program_id, accounts, rest),
        _ => Err(ProgramError::Custom(ERR_INVALID_INSTRUCTION_DATA)),
    }
}

/// Args layout (`rest`):
/// - market_id: u64 (8B)
/// - trading_cutoff_ts: i64 (8B) — passed as `end_ts` to `pm_amm::initialize_market`
/// - resolve_after_ts: i64 (8B) — strictly > trading_cutoff_ts
/// - expected_candle_open_ms: i64 (8B) — exact Phoenix `candle.time` epoch ms
/// - strike_e6: u64 (8B)
/// - initial_price_bps: u16 (2B)
/// - name_len: u32 (4B) + name UTF-8 bytes (1..=64B)
///
/// Accounts (16):
///  0. [signer, writable] payer
///  1. [] resolver
///  2. [writable] controller_state PDA (`["controller", market]`)
///  3. [writable] market_authority PDA (`["authority", market]`, 0-byte System owned)
///  4. [] pm_amm_program (`GV1FMGHR...`)
///  5. [writable] market
///  6. [] collateral_mint
///  7. [writable] yes_mint
///  8. [writable] no_mint
///  9. [writable] vault
/// 10. [writable] yes_metadata
/// 11. [writable] no_metadata
/// 12. [] token_metadata_program
/// 13. [] system_program
/// 14. [] token_program
/// 15. [] rent_sysvar
fn process_create_locked_market(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    if data.len() < 46 {
        return Err(ProgramError::Custom(ERR_INVALID_INSTRUCTION_DATA));
    }
    let market_id = u64::from_le_bytes(data[0..8].try_into().unwrap());
    let trading_cutoff_ts = i64::from_le_bytes(data[8..16].try_into().unwrap());
    let resolve_after_ts = i64::from_le_bytes(data[16..24].try_into().unwrap());
    let expected_candle_open_ms = i64::from_le_bytes(data[24..32].try_into().unwrap());
    let strike_e6 = u64::from_le_bytes(data[32..40].try_into().unwrap());
    let initial_price_bps = u16::from_le_bytes(data[40..42].try_into().unwrap());
    let name_len = u32::from_le_bytes(data[42..46].try_into().unwrap()) as usize;
    if name_len == 0 || name_len > 64 || data.len() != 46 + name_len {
        return Err(ProgramError::Custom(ERR_INVALID_INSTRUCTION_DATA));
    }
    let name_bytes = &data[46..46 + name_len];

    if resolve_after_ts <= trading_cutoff_ts
        || expected_candle_open_ms <= 0
        || resolve_after_ts < expected_candle_open_ms / 1000
        || strike_e6 == 0
    {
        msg!("Invalid timelock config: resolve_after_ts must be > trading_cutoff_ts and >= candle open");
        return Err(ProgramError::Custom(ERR_INVALID_TIMELOCK));
    }

    let iter = &mut accounts.iter();
    let payer = next_account_info(iter)?;
    let resolver = next_account_info(iter)?;
    let controller_state = next_account_info(iter)?;
    let market_authority = next_account_info(iter)?;
    let pm_amm_program = next_account_info(iter)?;
    let market = next_account_info(iter)?;
    let collateral_mint = next_account_info(iter)?;
    let yes_mint = next_account_info(iter)?;
    let no_mint = next_account_info(iter)?;
    let vault = next_account_info(iter)?;
    let yes_metadata = next_account_info(iter)?;
    let no_metadata = next_account_info(iter)?;
    let token_metadata_program = next_account_info(iter)?;
    let system_program = next_account_info(iter)?;
    let token_program = next_account_info(iter)?;
    let rent_sysvar = next_account_info(iter)?;

    if !payer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if pm_amm_program.key != &PM_AMM_PROGRAM_ID {
        return Err(ProgramError::Custom(ERR_INVALID_PM_AMM_PROGRAM));
    }
    if system_program.key != &solana_program::system_program::ID {
        return Err(ProgramError::IncorrectProgramId);
    }
    if !market_authority.data_is_empty() || market_authority.owner != &solana_program::system_program::ID {
        return Err(ProgramError::Custom(ERR_INVALID_PDA));
    }

    let (expected_controller, controller_bump) =
        Pubkey::find_program_address(&[SEED_CONTROLLER, market.key.as_ref()], program_id);
    if controller_state.key != &expected_controller {
        return Err(ProgramError::Custom(ERR_INVALID_PDA));
    }
    let (expected_authority, authority_bump) =
        Pubkey::find_program_address(&[SEED_AUTHORITY, market.key.as_ref()], program_id);
    if market_authority.key != &expected_authority {
        return Err(ProgramError::Custom(ERR_INVALID_PDA));
    }

    // 1. Transfer temporary rent buffer from payer -> 0-byte system-owned market_authority PDA
    let pre_auth_lamports = market_authority.lamports();
    invoke(
        &system_instruction::transfer(payer.key, market_authority.key, INIT_FUNDING_LAMPORTS),
        &[payer.clone(), market_authority.clone(), system_program.clone()],
    )?;

    // 2. CPI into GV1FMGHR::initialize_market with market_authority PDA as Signer & Payer
    let mut cpi_data = Vec::with_capacity(8 + 8 + 8 + 4 + name_len + 2);
    cpi_data.extend_from_slice(&PM_AMM_INIT_MARKET_DISC);
    cpi_data.extend_from_slice(&market_id.to_le_bytes());
    cpi_data.extend_from_slice(&trading_cutoff_ts.to_le_bytes());
    cpi_data.extend_from_slice(&(name_len as u32).to_le_bytes());
    cpi_data.extend_from_slice(name_bytes);
    cpi_data.extend_from_slice(&initial_price_bps.to_le_bytes());

    let cpi_ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(*market_authority.key, true),
            AccountMeta::new(*market.key, false),
            AccountMeta::new_readonly(*collateral_mint.key, false),
            AccountMeta::new(*yes_mint.key, false),
            AccountMeta::new(*no_mint.key, false),
            AccountMeta::new(*vault.key, false),
            AccountMeta::new(*yes_metadata.key, false),
            AccountMeta::new(*no_metadata.key, false),
            AccountMeta::new_readonly(*token_metadata_program.key, false),
            AccountMeta::new_readonly(*system_program.key, false),
            AccountMeta::new_readonly(*token_program.key, false),
            AccountMeta::new_readonly(*rent_sysvar.key, false),
        ],
        data: cpi_data,
    };

    let auth_seeds: &[&[u8]] = &[SEED_AUTHORITY, market.key.as_ref(), &[authority_bump]];
    invoke_signed(
        &cpi_ix,
        &[
            market_authority.clone(),
            market.clone(),
            collateral_mint.clone(),
            yes_mint.clone(),
            no_mint.clone(),
            vault.clone(),
            yes_metadata.clone(),
            no_metadata.clone(),
            token_metadata_program.clone(),
            system_program.clone(),
            token_program.clone(),
            rent_sysvar.clone(),
            pm_amm_program.clone(),
        ],
        &[auth_seeds],
    )?;

    // 3. Sweep all unused surplus lamports back from market_authority -> payer
    let post_auth_lamports = market_authority.lamports();
    if post_auth_lamports > pre_auth_lamports {
        let surplus = post_auth_lamports - pre_auth_lamports;
        invoke_signed(
            &system_instruction::transfer(market_authority.key, payer.key, surplus),
            &[market_authority.clone(), payer.clone(), system_program.clone()],
            &[auth_seeds],
        )?;
    }

    // 4. Create & write immutable ControllerState PDA (handles prefunded PDA griefing safely)
    let rent_lamports = Rent::get()?.minimum_balance(STATE_SIZE);
    let ctrl_seeds: &[&[u8]] = &[SEED_CONTROLLER, market.key.as_ref(), &[controller_bump]];
    if controller_state.owner != &solana_program::system_program::ID || !controller_state.data_is_empty() {
        return Err(ProgramError::AccountAlreadyInitialized);
    }
    let existing_lamports = controller_state.lamports();
    if existing_lamports == 0 {
        invoke_signed(
            &system_instruction::create_account(
                payer.key,
                controller_state.key,
                rent_lamports,
                STATE_SIZE as u64,
                program_id,
            ),
            &[payer.clone(), controller_state.clone(), system_program.clone()],
            &[ctrl_seeds],
        )?;
    } else {
        if existing_lamports < rent_lamports {
            invoke(
                &system_instruction::transfer(
                    payer.key,
                    controller_state.key,
                    rent_lamports - existing_lamports,
                ),
                &[payer.clone(), controller_state.clone(), system_program.clone()],
            )?;
        }
        invoke_signed(
            &system_instruction::allocate(controller_state.key, STATE_SIZE as u64),
            &[controller_state.clone(), system_program.clone()],
            &[ctrl_seeds],
        )?;
        invoke_signed(
            &system_instruction::assign(controller_state.key, program_id),
            &[controller_state.clone(), system_program.clone()],
            &[ctrl_seeds],
        )?;
    }

    let state = ControllerState {
        market: *market.key,
        market_authority: *market_authority.key,
        resolver: *resolver.key,
        trading_cutoff_ts,
        resolve_after_ts,
        expected_candle_open_ms,
        strike_e6,
        resolved: false,
        winning_side: 0,
        observed_mark_close_e6: 0,
        controller_bump,
        authority_bump,
    };
    state.pack(&mut controller_state.try_borrow_mut_data()?)?;

    msg!(
        "ClearLine Timelock locked market={} cutoff={} resolve_after={} expected_candle_open_ms={} strike_e6={}",
        market.key,
        trading_cutoff_ts,
        resolve_after_ts,
        expected_candle_open_ms,
        strike_e6
    );
    Ok(())
}

/// Args layout (`rest`):
/// - mark_close_e6: u64 (8B)
/// - candle_open_ms: i64 (8B)
///
/// Accounts (5):
///  0. [signer] resolver
///  1. [writable] controller_state PDA
///  2. [] market_authority PDA
///  3. [writable] market
///  4. [] pm_amm_program (`GV1FMGHR...`)
fn process_resolve_locked_market(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    if data.len() != 16 {
        return Err(ProgramError::Custom(ERR_INVALID_INSTRUCTION_DATA));
    }
    let mark_close_e6 = u64::from_le_bytes(data[0..8].try_into().unwrap());
    let candle_open_ms = i64::from_le_bytes(data[8..16].try_into().unwrap());
    if mark_close_e6 == 0 {
        return Err(ProgramError::Custom(ERR_INVALID_INSTRUCTION_DATA));
    }

    let iter = &mut accounts.iter();
    let resolver = next_account_info(iter)?;
    let controller_state = next_account_info(iter)?;
    let market_authority = next_account_info(iter)?;
    let market = next_account_info(iter)?;
    let pm_amm_program = next_account_info(iter)?;

    if !resolver.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if controller_state.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }
    if pm_amm_program.key != &PM_AMM_PROGRAM_ID {
        return Err(ProgramError::Custom(ERR_INVALID_PM_AMM_PROGRAM));
    }

    let mut state = ControllerState::unpack(&controller_state.try_borrow_data()?)?;
    if state.resolved {
        return Err(ProgramError::Custom(ERR_ALREADY_RESOLVED));
    }
    let expected_ctrl = Pubkey::create_program_address(
        &[SEED_CONTROLLER, market.key.as_ref(), &[state.controller_bump]],
        program_id,
    )
    .map_err(|_| ProgramError::Custom(ERR_INVALID_PDA))?;
    let expected_auth = Pubkey::create_program_address(
        &[SEED_AUTHORITY, market.key.as_ref(), &[state.authority_bump]],
        program_id,
    )
    .map_err(|_| ProgramError::Custom(ERR_INVALID_PDA))?;
    if *controller_state.key != expected_ctrl
        || *market_authority.key != expected_auth
        || state.market != *market.key
        || state.market_authority != *market_authority.key
        || market_authority.owner != &solana_program::system_program::ID
        || !market_authority.data_is_empty()
    {
        return Err(ProgramError::Custom(ERR_INVALID_PDA));
    }
    if state.resolver != *resolver.key {
        msg!("UnauthorizedResolver: expected {}", state.resolver);
        return Err(ProgramError::Custom(ERR_UNAUTHORIZED_RESOLVER));
    }

    // 1. Enforce timelock strictly AFTER resolve_after_ts (> trading_cutoff_ts)
    let now_ts = Clock::get()?.unix_timestamp;
    if now_ts < state.resolve_after_ts {
        msg!(
            "ResolutionTooEarly: chain_now={} < resolve_after_ts={}",
            now_ts,
            state.resolve_after_ts
        );
        return Err(ProgramError::Custom(ERR_RESOLUTION_TOO_EARLY));
    }

    // 2. Enforce EXACT candle open timestamp equality (Phoenix candle.time == open ms)
    if candle_open_ms != state.expected_candle_open_ms {
        msg!(
            "WrongCandleWindow: provided={} != expected={}",
            candle_open_ms,
            state.expected_candle_open_ms
        );
        return Err(ProgramError::Custom(ERR_WRONG_CANDLE_WINDOW));
    }

    // 3. Deterministic on-chain strike comparison: YES (0) iff mark_close_e6 >= strike_e6 else NO (1)
    let side_byte: u8 = if mark_close_e6 >= state.strike_e6 { 0 } else { 1 };
    let mut cpi_data = [0u8; 9];
    cpi_data[0..8].copy_from_slice(&PM_AMM_RESOLVE_MARKET_DISC);
    cpi_data[8] = side_byte;

    let cpi_ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new_readonly(*market_authority.key, true),
            AccountMeta::new(*market.key, false),
        ],
        data: cpi_data.to_vec(),
    };

    let auth_seeds: &[&[u8]] = &[SEED_AUTHORITY, market.key.as_ref(), &[state.authority_bump]];
    invoke_signed(
        &cpi_ix,
        &[market_authority.clone(), market.clone(), pm_amm_program.clone()],
        &[auth_seeds],
    )?;

    state.resolved = true;
    state.winning_side = side_byte + 1; // 1 = YES, 2 = NO
    state.observed_mark_close_e6 = mark_close_e6;
    state.pack(&mut controller_state.try_borrow_mut_data()?)?;

    msg!(
        "ClearLine Timelock resolved market={} mark_close_e6={} strike_e6={} side={}",
        market.key,
        mark_close_e6,
        state.strike_e6,
        if side_byte == 0 { "YES" } else { "NO" }
    );
    Ok(())
}
