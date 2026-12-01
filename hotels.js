/* Hotel bookings are permission checked and stored per Service. */
(() => {
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const roomTypes=['Single','Twin','Double','Triple','Suite','Family','Other'];
  const statuses=['Draft','Requested','Confirmed','Checked in','Checked out','Cancelled'];
  const nights=d=>d.checkIn&&d.checkOut?Math.max(0,Math.round((Date.parse(d.checkOut)-Date.parse(d.checkIn))/86400000)):0;
  async function mount(host,{serviceId,api}) {
    if(!host)return;
    const compose = async (booking,trigger) => {
      if (!booking) return;
      try { const {openHotelEmail}=await import('./hotel-email.mjs'); if(host.isConnected)openHotelEmail({api,serviceId,booking,trigger}); }
      catch(error){notice(error.message,true);}
    };
    let bookings=[],people=[],editable=false,draft=null,saving=false,searchTimer=null,searchSerial=0;
    const input=(label,key,type='text',extra='')=>'<label class="hfo-field"><span>'+label+'</span><input name="'+key+'" type="'+type+'" value="'+esc(draft.data[key])+'" '+extra+'></label>';
    const notice=(text,failed=false)=>{const n=host.querySelector('[data-hotel-message]');if(n){n.textContent=text;n.classList.toggle('hfo-alert',failed);}};
    function form(){
      const d=draft.data;
      return '<form data-hotel-form class="hfo-hotel-form" aria-labelledby="hfoHotelFormTitle">'+
        '<header class="hfo-hotel-editor-head"><h4 id="hfoHotelFormTitle" tabindex="-1">'+(draft.id?'Edit booking':'New booking')+'</h4><button class="hfo-btn" type="button" data-hotel-close>Close</button></header>'+
        '<div class="hfo-hotel-editor-body"><div class="hfo-hotel-editor-columns">'+
        '<section class="hfo-hotel-editor-section"><h5>Hotel & contact</h5><div class="hfo-hotel-editor-grid">'+
        '<div class="hfo-hotel-search"><label class="hfo-field"><span>Hotel name *</span><input name="hotel" type="text" value="'+esc(d.hotel)+'" required maxlength="300" autocomplete="off" aria-label="Hotel name" aria-controls="hfo-hotel-results"></label><div id="hfo-hotel-results" class="hfo-hotel-results" role="listbox" hidden></div><small class="hfo-muted">Search hotel names, or enter one manually. Search data © OpenStreetMap contributors via Photon.</small></div>'+
        input('Address / location','address')+input('Hotel contact / telephone','contact')+input('Hotel email','email','email','maxlength="300" placeholder="reservations@example.com"')+
        '</div></section><section class="hfo-hotel-editor-section"><div class="hfo-hotel-editor-section-head"><h5>Stay & rooms</h5><span class="hfo-hotel-nights"><output data-hotel-nights>'+nights(d)+'</output> <span data-hotel-night-label>Nights</span></span></div><div class="hfo-hotel-editor-grid">'+
        input('Check-in','checkIn','date')+input('Check-out','checkOut','date')+
        '<label class="hfo-field"><span>Room type</span><select name="roomType"><option value="">Select room type</option>'+[...roomTypes,...(d.roomType&&!roomTypes.includes(d.roomType)?[d.roomType]:[])].map(v=>'<option value="'+esc(v)+'" '+(v===d.roomType?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>'+
        input('Number of rooms','rooms','number','min="1" max="1000" step="1"')+
        input('Rate per room / night','rate','number','min="0" step="0.01"')+
        input('Currency','currency','text','maxlength="3" pattern="[A-Z]{3}"')+
        '</div></section><section class="hfo-hotel-editor-section"><h5>Booking details</h5><div class="hfo-hotel-editor-grid">'+
        input('Booking / confirmation reference','bookingRef')+
        '<label class="hfo-field"><span>Booking status</span><select name="status">'+statuses.map(v=>'<option '+(v===d.status?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
        '<label class="hfo-field hfo-hotel-wide"><span>Notes / meals / special requests</span><textarea name="notes" maxlength="1000">'+esc(d.notes)+'</textarea></label>'+
        '</div></section><fieldset class="hfo-hotel-editor-section hfo-hotel-guests"><legend>Guests from this service</legend>'+
        '<p class="hfo-hotel-guest-count"><output data-hotel-guest-count></output> selected</p><div class="hfo-hotel-guest-list">'+
        (people.length?people.map(p=>'<label><input type="checkbox" name="personIds" value="'+esc(p.id)+'" '+(d.personIds?.includes(p.id)?'checked':'')+'><span>'+esc(p.name)+'</span></label>').join(''):'<p>Add people in the roster first, then reopen Hotel to select guests.</p>')+
        '</div></fieldset></div></div>'+
        '<footer class="hfo-hotel-editor-foot"><div><span>Estimated room total</span><strong data-hotel-total></strong><small>Excludes taxes and extras</small></div>'+
        '<button class="hfo-btn primary" type="submit">Save booking</button></footer></form>';
    }
    function render(){
      host.innerHTML='<div class="hfo-toolbar"><div><h3>Hotel</h3><small class="hfo-muted">'+bookings.filter(b=>b.data.status!=='Cancelled').length+' active bookings</small></div>'+(editable&&!draft?'<button class="hfo-btn primary" data-hotel-add>+ Add hotel</button>':'')+'</div><p data-hotel-message role="status"></p>'+
        (draft?form():'')+'<div class="hfo-hotel-list">'+
        (bookings.length?bookings.map(b=>{
          const d=b.data,guestNames=(d.personIds||[]).map(id=>people.find(p=>p.id===id)?.name||'Guest no longer in roster');
          const cost=d.rate&&d.rooms&&nights(d)?Number(d.rate)*Number(d.rooms)*nights(d):null;
          return '<article class="hfo-hotel-card"><div class="hfo-toolbar"><h4>'+esc(d.hotel)+'</h4><span class="hfo-status">'+esc(d.status)+'</span></div><p>'+esc(d.checkIn||'Check-in not set')+' → '+esc(d.checkOut||'Check-out not set')+' · '+nights(d)+' nights</p><p>'+esc(d.roomType||'Room type not set')+' · '+esc(d.rooms||'—')+' rooms</p><p><b>Guests:</b> '+esc(guestNames.join(', ')||'Not selected')+'</p><p><b>Reference:</b> '+esc(d.bookingRef||'—')+'</p><p>'+esc(d.address||'')+' '+esc(d.contact||'')+'</p>'+(cost===null?'':'<p>Estimated rooms: '+cost.toLocaleString(undefined,{maximumFractionDigits:2})+' '+esc(d.currency)+'</p>')+(d.notes?'<p>'+esc(d.notes)+'</p>':'')+(editable?'<button class="hfo-btn" data-hotel-email="'+esc(b.id)+'">Compose Email</button>':'')+(editable?'<button class="hfo-btn" data-hotel-edit="'+esc(b.id)+'">Edit booking</button>':'')+'</article>';
        }).join(''):'<p class="hfo-muted">No hotel bookings yet.</p>')+'</div>';
      updateEstimate();
    }
    function capture(){
      const f=host.querySelector('[data-hotel-form]');if(!draft||!f)return;
      const values=new FormData(f);draft.data=Object.fromEntries(values);draft.data.personIds=values.getAll('personIds');draft.data.currency=String(draft.data.currency||'').toUpperCase();
    }
    function updateEstimate(){
      if(!draft)return;
      const d=draft.data,n=nights(d);
      host.querySelector('[data-hotel-nights]').textContent=String(n);
      host.querySelector('[data-hotel-night-label]').textContent=n===1?'night':'nights';
      host.querySelector('[data-hotel-guest-count]').textContent=String(host.querySelectorAll('[data-hotel-form] [name="personIds"]:checked').length);
      host.querySelector('[data-hotel-total]').textContent=d.rate&&d.rooms&&n?((Number(d.rate)*Number(d.rooms)*n).toLocaleString(undefined,{maximumFractionDigits:2})+' '+(d.currency||'')):'—';
    }
    function searchResults(items){
      const box=host.querySelector('[data-hotel-form] .hfo-hotel-results');if(!box)return;
      box.innerHTML=items.map((item,i)=>'<button type="button" role="option" data-hotel-result="'+i+'"><strong>'+esc(item.name)+'</strong><span>'+esc(item.address)+'</span></button>').join('');
      box.hidden=!items.length;box._items=items;
    }
    async function searchHotels(query,serial){
      try{
        const response=await fetch('/api/hotel-search?q='+encodeURIComponent(query),{headers:{Accept:'application/json'}});
        if(!response.ok)throw Error('Search unavailable');
        const result=await response.json();
        if(serial!==searchSerial||!draft||host.querySelector('[name="hotel"]')?.value.trim()!==query)return;
        const items=(result.hotels||[]).filter(item=>item.name);
        searchResults(items);
      }catch{if(serial===searchSerial)searchResults([]);}
    }
    host.addEventListener('input',event=>{
      if(saving)return;
      capture();updateEstimate();
      if(event.target.matches('[name="hotel"]')){
        clearTimeout(searchTimer);searchSerial++;searchResults([]);
        const q=event.target.value.trim(),serial=searchSerial;
        if(q.length>=3)searchTimer=setTimeout(()=>searchHotels(q,serial),600);
      }
    });
    host.addEventListener('change',()=>{if(!saving){capture();updateEstimate();}});
    host.addEventListener('click',event=>{
      const b=event.target.closest('button');if(!b||saving)return;
      if(b.hasAttribute('data-hotel-result')){
        const box=host.querySelector('.hfo-hotel-results'),item=box?._items?.[Number(b.dataset.hotelResult)];
        if(!item)return;
        host.querySelector('[name="hotel"]').value=item.name;
        if(item.address)host.querySelector('[name="address"]').value=item.address;
        searchSerial++;clearTimeout(searchTimer);searchResults([]);capture();return;
      }
      if(b.hasAttribute('data-hotel-email')){void compose(bookings.find(r=>r.id===b.dataset.hotelEmail),b);return;}
      if(b.hasAttribute('data-hotel-add'))draft={data:{hotel:'',status:'Draft',currency:'THB',rooms:'1',personIds:[]}};
      else if(b.dataset.hotelEdit){const record=bookings.find(r=>r.id===b.dataset.hotelEdit);draft={id:record.id,version:record.version,data:structuredClone(record.data)};}
      else if(b.hasAttribute('data-hotel-close'))draft=null;
      else return;
      render();
      host.querySelector('#hfoHotelFormTitle')?.focus();
    });
    host.addEventListener('submit',async event=>{
      if(!event.target.matches('[data-hotel-form]'))return;
      event.preventDefault();if(saving)return;capture();saving=true;
      event.target.querySelectorAll('input,select,textarea,button').forEach(e=>e.disabled=true);
      notice('Saving booking…');
      try{
        const result=await api('saveHotel',{serviceId,...draft});
        if(!host.isConnected)return;
        const i=bookings.findIndex(b=>b.id===result.booking.id);
        if(i<0)bookings.push(result.booking);else bookings[i]=result.booking;
        draft=null;render();notice('Booking saved');
      }catch(error){if(host.isConnected){notice(error.message,true);event.target.querySelectorAll('input,select,textarea,button').forEach(e=>e.disabled=false);}}
      finally{saving=false;}
    });
    try{const result=await api('hotels',{serviceId},'GET');if(!host.isConnected)return;({bookings,people,editable}=result);render();}
    catch(error){if(host.isConnected)host.textContent=error.message;}
  }
  window.HarborFlowHotels={mount};
})();
